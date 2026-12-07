import { createHash, createHmac, randomBytes } from 'node:crypto'
import { BrowserWindow } from 'electron'
import Hyperswarm from 'hyperswarm'
import * as Y from 'yjs'
import { IPC } from '@shared/ipc'
import type { JoinProgress, JoinRequest, JoinResult, PeerPresence, Presence, ShareInfo } from '@shared/types'

// Colaboração P2P (Hyperswarm), sem servidor:
// - Cada workspace compartilhado tem um SEGREDO e um CÓDIGO DE CONVITE, guardados no local.json de
//   cada participante (não sincronizam: trocá-los depois de uma remoção corta quem saiu).
// - Tópico do workspace = hash(UUID + segredo): os participantes com o workspace aberto se
//   encontram nele e sincronizam o documento Yjs (estado inicial + cada alteração).
// - Tópico do convite = hash(código): quem tem o código procura nele; qualquer participante online
//   recebe o pedido, pede aprovação (se ligada) e entrega o UUID, o segredo e a cópia completa.
// A conexão do Hyperswarm já é criptografada (Noise). Além disso, no tópico do workspace cada lado
// prova que conhece o segredo (HMAC da chave pública do outro), antes de qualquer dado.
// IDENTIDADE: cada instalação do app tem uma chave fixa (a da conexão, autenticada pelo Noise), que
// fica registrada no participante (members[id].key). Só sincroniza com chaves de participantes
// ativos: quem foi removido é recusado mesmo conhecendo o segredo.
// VERSÃO DO ACESSO: trocar o código de convite aumenta a versão (epoch); quem está conectado recebe
// na hora e quem estava offline recebe ao se reconectar.

type Access = { secret: string; inviteCode: string; epoch?: number }

/** O que o P2P precisa do armazenamento dos workspaces (evita dependência circular). */
export type P2PHost = {
  readAccess: (id: string) => Access | null
  writeAccess: (id: string, access: Access) => void
  /** Inclui quem entrou na lista de participantes (no documento do workspace). */
  addMember: (id: string, memberId: string, name: string, color: string, key: string) => void
  /** Quem sou eu neste workspace (para a presença). */
  myMember: (id: string) => { memberId: string; name: string; color: string } | null
  /** Registra a minha chave no meu participante (para os outros me reconhecerem). */
  ensureMyKey: (id: string, key: string) => void
  /** Semente fixa da identidade desta instalação (32 bytes). */
  identitySeed: () => Buffer
  /** Recebeu a cópia de um workspace: cria (ou mescla com o que já existe) e devolve o resumo. */
  importWorkspace: (wsId: string, state: Uint8Array, memberId: string, access: Access, me: { name: string; color: string }) => JoinResult
  requireApproval: (doc: Y.Doc) => boolean
  /** Workspace deste computador que já usa este código de convite (você já participa dele). */
  findByInviteCode: (code: string) => JoinResult | null
  /** Backup "antes de operação de risco" do estado dado (sincronizar, exclusão grande recebida). */
  backup: (id: string, doc: Y.Doc, reason: string) => void
}

type Msg =
  // reply: resposta a uma apresentação (quem responde não espera resposta de volta).
  | { t: 'hello-ws'; wsId: string; proof: string; reply?: boolean }
  // Sincronização sempre diz de qual workspace é: uma conexão (uma por pessoa) serve a vários workspaces.
  | { t: 'sv'; wsId: string; sv: string }
  | { t: 'upd'; wsId: string; data: string }
  | { t: 'join'; code: string; memberId: string; name: string; color: string }
  | { t: 'join-wait' }
  | { t: 'join-ok'; wsId: string; secret: string; name: string; host: string; state: string; epoch?: number }
  | { t: 'join-no'; reason: 'recusado' | 'membro' }
  | { t: 'presence'; wsId: string; p: Presence | null }
  | { t: 'access'; wsId: string; inviteCode: string; epoch: number }

type Conn = {
  socket: NodeJS.ReadWriteStream & { remotePublicKey: Buffer; destroy: () => void; on: (ev: string, fn: (...a: never[]) => void) => void; write: (b: Buffer) => boolean }
  /** Workspaces sincronizados por esta conexão (depois da prova do segredo de cada um). */
  ws: Set<string>
  buf: Buffer
  /** Workspaces em que já nos apresentamos nesta conexão. */
  helloSent: Set<string>
  /** Apresentações recebidas de workspaces que ainda não estão abertos aqui (ex.: logo depois de entrar). */
  helloWaiting: Map<string, string>
  /** Presença de quem está do outro lado, por workspace. */
  presence: Map<string, Presence>
  /** Tratando um pedido de entrada desta conexão (ignora os reenvios enquanto isso). */
  joinBusy?: boolean
  /** Workspaces em que já recebeu a primeira sincronização (a que mescla o que cada lado fez desconectado). */
  synced: Set<string>
}

/** Exclusão grande: a partir de quantas coisas apagadas de uma vez (cards, fios, grupos, blueprints, estações, trens, pastas). */
const BIG_DELETE = 10
const SYNC_BACKUP_EVERY = 10 * 60 * 1000
const DELETE_BACKUP_EVERY = 60 * 1000

/** Quantas coisas o workspace tem (as da lixeira também contam: só sair de vez é exclusão). */
function liveCount(doc: Y.Doc): number {
  return ['cards', 'links', 'groups', 'blueprints', 'stations', 'trains', 'folders'].reduce((n, k) => n + doc.getMap(k).size, 0)
}
const hasContent = (doc: Y.Doc) => liveCount(doc) > 0
/** A alteração traz algo que este documento ainda não tem (alguma pessoa com edições a mais). */
function bringsNew(doc: Y.Doc, update: Uint8Array): boolean {
  // (encodeStateVectorFromUpdate não serve: numa atualização parcial, que não começa do zero, volta vazio.)
  const mine = Y.decodeStateVector(Y.encodeStateVector(doc))
  return Y.decodeUpdate(update).structs.some((st) => !(st instanceof Y.Skip) && st.id.clock + st.length > (mine.get(st.id.client) ?? 0))
}
/** Quantos trechos a alteração apaga no Yjs. */
function deletedStructs(update: Uint8Array): number {
  let n = 0
  for (const ranges of Y.decodeUpdate(update).ds.clients.values()) for (const r of ranges) n += r.len
  return n
}

const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64')
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'))
const topicOfWs = (wsId: string, secret: string) => createHash('sha256').update(`factoryplan/ws/${wsId}/${secret}`).digest()
const topicOfInvite = (code: string) => createHash('sha256').update(`factoryplan/invite/${normalizeCode(code)}`).digest()
const proofFor = (secret: string, key: Buffer) => createHmac('sha256', secret).update(key).digest('hex')

export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^FPLAN/, '')

/** Código no formato FPLAN-XXXX-XXXX-XXXX (sem letras que se confundem: 0/O, 1/I). */
function newInviteCode(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = randomBytes(12)
  const chars = [...bytes].map((b) => abc[b % abc.length]).join('')
  return `FPLAN-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`
}

function send(c: Conn, msg: Msg): void {
  const body = Buffer.from(JSON.stringify(msg), 'utf-8')
  const head = Buffer.alloc(4)
  head.writeUInt32BE(body.length)
  c.socket.write(Buffer.concat([head, body]))
}

/** Mensagens completas recebidas (cada uma com 4 bytes de tamanho na frente). */
function onFrames(c: Conn, chunk: Buffer, handle: (m: Msg) => void): void {
  c.buf = Buffer.concat([c.buf, chunk])
  while (c.buf.length >= 4) {
    const len = c.buf.readUInt32BE(0)
    if (c.buf.length < 4 + len) return
    const body = c.buf.subarray(4, 4 + len)
    c.buf = c.buf.subarray(4 + len)
    try {
      handle(JSON.parse(body.toString('utf-8')) as Msg)
    } catch (err) {
      console.error('P2P: mensagem inválida', err)
    }
  }
}

const toRenderer = (channel: string, ...args: unknown[]) => BrowserWindow.getAllWindows()[0]?.webContents.send(channel, ...args)

/**
 * Pode sincronizar com esta chave? Sim se for de um participante ativo. Chave desconhecida só é
 * aceita enquanto houver participante ativo ainda sem chave registrada (workspaces de antes da
 * identidade fixa): depois que todos têm chave, desconhecido é recusado.
 */
function authorized(doc: Y.Doc, key: string): boolean {
  let known = false
  let legacy = false
  for (const m of (doc.getMap('members') as Y.Map<Y.Map<unknown>>).values()) {
    const k = m.get('key')
    if (k === key) {
      known = true
      if (!m.get('removed')) return true
    } else if (!k && !m.get('removed')) legacy = true
  }
  return !known && legacy
}

export class P2P {
  private _swarm: Hyperswarm | null = null
  /** A rede só começa no primeiro uso (depois que as pastas de dados estão definidas). */
  private get swarm(): Hyperswarm {
    if (!this._swarm) {
      const sw = new Hyperswarm({ seed: this.host.identitySeed() })
      sw.on('connection', (socket: Conn['socket']) => this.onConnection(socket))
      const dht = (sw as unknown as { dht: { online: boolean; degraded: boolean; on: (e: string, f: () => void) => void } }).dht
      dht.on('network-update', () => toRenderer(IPC.p2pStatus, this.status()))
      this._swarm = sw
    }
    return this._swarm
  }
  /** Minha chave (identidade desta instalação), em hexadecimal. */
  get myKey(): string {
    return this.swarm.keyPair.publicKey.toString('hex')
  }
  private conns = new Set<Conn>()
  /** Workspaces abertos e participando da rede: documento e o que foi anunciado. */
  private live = new Map<string, { doc: Y.Doc; access: Access; onUpdate: (u: Uint8Array, origin: unknown) => void }>()
  /** Pedidos de entrada aguardando a resposta de quem está usando o app. */
  private pending = new Map<string, (ok: boolean) => void>()
  /** Entrada em andamento (quem está pedindo para entrar). */
  private joining: { code: string; memberId: string; me: { name: string; color: string }; done: (r: JoinResult) => void; progress: (p: JoinProgress) => void; waiting?: boolean } | null = null

  constructor(private host: P2PHost) {}

  /** Conexão com a rede (sem rede, nada sincroniza; as alterações ficam salvas aqui). */
  status(): { online: boolean } {
    const dht = this._swarm ? (this._swarm as unknown as { dht: { online: boolean } }).dht : null
    return { online: dht ? dht.online : true }
  }

  /** Workspace aberto: entra no tópico dele (e no do convite) se já for compartilhado. */
  attach(wsId: string, doc: Y.Doc): void {
    // Já na rede (ex.: compartilhado em segundo plano que agora foi aberto na tela).
    if (this.live.has(wsId)) return
    const onUpdate = (u: Uint8Array, origin: unknown) => {
      // Alterações que não vieram da interface (de outra pessoa ou do próprio P2P) vão para ela.
      if (origin !== 'renderer') toRenderer(IPC.wsRemoteUpdate, wsId, u)
      // Toda alteração vai para os outros participantes conectados (menos de quem veio).
      for (const c of this.conns) if (c.ws.has(wsId) && c !== origin) send(c, { t: 'upd', wsId, data: b64(u) })
    }
    doc.on('update', onUpdate)
    const access = this.host.readAccess(wsId)
    this.live.set(wsId, { doc, access: access ?? { secret: '', inviteCode: '' }, onUpdate })
    if (access) {
      // Os outros me reconhecem pela chave desta instalação.
      this.host.ensureMyKey(wsId, this.myKey)
      // Presença de fundo: online para o grupo, sem estar vendo este workspace (sem ponteiro).
      const bg = this.backgroundPresence(wsId)
      if (bg) this.myPresence.set(wsId, bg)
      this.announce(wsId, access)
      // O Hyperswarm mantém uma conexão por pessoa: quem já está conectado (ex.: pelo convite)
      // começa a sincronizar este workspace pela mesma conexão.
      for (const c of this.conns) {
        this.sendHello(c, wsId)
        const proof = c.helloWaiting.get(wsId)
        if (proof) this.onMessage(c, { t: 'hello-ws', wsId, proof })
      }
    }
  }

  detach(wsId: string): void {
    const l = this.live.get(wsId)
    if (!l) return
    l.doc.off('update', l.onUpdate)
    this.live.delete(wsId)
    if (l.access.secret) {
      void this.swarm.leave(topicOfWs(wsId, l.access.secret))
      void this.swarm.leave(topicOfInvite(l.access.inviteCode))
    }
    this.myPresence.delete(wsId)
    // A conexão continua aberta (o Hyperswarm desiste de quem desconecta várias vezes): só para de
    // sincronizar este workspace por ela.
    for (const c of this.conns) {
      if (c.ws.has(wsId)) {
        send(c, { t: 'presence', wsId, p: null })
        c.ws.delete(wsId)
        c.synced.delete(wsId)
      }
      c.helloSent.delete(wsId)
      c.helloWaiting.delete(wsId)
      c.presence.delete(wsId)
    }
  }

  private announce(wsId: string, access: Access): void {
    this.swarm.join(topicOfWs(wsId, access.secret), { server: true, client: true })
    this.swarm.join(topicOfInvite(access.inviteCode), { server: true, client: false })
  }

  /** Compartilhar: cria o segredo e o código na primeira vez e passa a receber pedidos. */
  share(wsId: string, regenerate = false): ShareInfo {
    const l = this.live.get(wsId)
    if (!l) throw new Error('Workspace não está aberto')
    let access = this.host.readAccess(wsId)
    if (!access || regenerate) {
      if (access) void this.swarm.leave(topicOfInvite(access.inviteCode))
      const first = !access
      access = { secret: access?.secret ?? randomBytes(32).toString('hex'), inviteCode: newInviteCode(), epoch: (access?.epoch ?? 0) + 1 }
      this.host.writeAccess(wsId, access)
      l.access = access
      if (first) this.host.ensureMyKey(wsId, this.myKey)
      this.announce(wsId, access)
      for (const c of this.conns) {
        this.sendHello(c, wsId)
        // Código novo: vai na hora para quem está conectado (quem está offline recebe ao voltar).
        if (c.ws.has(wsId)) send(c, { t: 'access', wsId, inviteCode: access.inviteCode, epoch: access.epoch ?? 0 })
      }
    }
    return { inviteCode: access.inviteCode, peers: [...this.conns].filter((c) => c.ws.has(wsId)).length }
  }

  /** Resposta de quem está usando o app a um pedido de entrada. */
  respond(requestId: string, ok: boolean): void {
    this.pending.get(requestId)?.(ok)
    this.pending.delete(requestId)
  }

  /** Entrar num workspace com o código: procura, pede, espera a resposta e baixa a cópia. */
  join(code: string, memberId: string, me: { name: string; color: string }, progress: (p: JoinProgress) => void): Promise<JoinResult> {
    this.cancelJoin()
    // Já participa deste workspace (o código é o do grupo de um workspace daqui): só abre.
    const mine = this.host.findByInviteCode(normalizeCode(code))
    if (mine) return Promise.resolve(mine)
    const topic = topicOfInvite(code)
    return new Promise<JoinResult>((resolve) => {
      const msg: Msg = { t: 'join', code: normalizeCode(code), memberId, name: me.name, color: me.color }
      // Durante os 45 s, tenta de verdade: quem abrir o workspace no meio do caminho também recebe.
      // - reenvia o pedido pelas conexões abertas a cada 3 s (quem acabou de abrir responde);
      // - refaz a busca na rede a cada 6 s (acha quem acabou de se anunciar).
      const discovery = this.swarm.join(topic, { server: false, client: true })
      const resend = setInterval(() => {
        if (this.joining?.waiting) return
        for (const c of this.conns) send(c, msg)
      }, 3_000)
      const refresh = setInterval(() => void discovery.refresh({ client: true, server: false }).catch(() => {}), 6_000)
      // 45 s para achar alguém; depois que o pedido chegou (aguardando aprovação), espera a resposta.
      const timer = setTimeout(() => {
        if (!this.joining?.waiting) finish({ status: 'ninguem' })
      }, 45_000)
      const finish = (r: JoinResult) => {
        clearTimeout(timer)
        clearInterval(resend)
        clearInterval(refresh)
        if (this.joining?.done !== finish) return
        this.joining = null
        void this.swarm.leave(topic)
        resolve(r)
      }
      this.joining = { code, memberId, me, done: finish, progress }
      progress('procurando')
      // Quem já está conectado (ex.: o mesmo grupo de antes) recebe o pedido pela conexão aberta.
      for (const c of this.conns) send(c, msg)
    })
  }

  cancelJoin(): void {
    this.joining?.done({ status: 'cancelado' })
  }

  private onConnection(socket: Conn['socket']): void {
    const c: Conn = { socket, ws: new Set(), synced: new Set(), buf: Buffer.alloc(0), helloSent: new Set(), helloWaiting: new Map(), presence: new Map() }
    this.conns.add(c)
    socket.on('data', (chunk: Buffer) => onFrames(c, chunk, (m) => this.onMessage(c, m)))
    socket.on('error', () => {})
    socket.on('close', () => {
      this.conns.delete(c)
      for (const wsId of c.presence.keys()) this.emitPresence(wsId)
    })

    // Quem está entrando fala primeiro; quem tem workspaces abertos se apresenta em cada um deles.
    if (this.joining) {
      const j = this.joining
      send(c, { t: 'join', code: normalizeCode(j.code), memberId: j.memberId, name: j.me.name, color: j.me.color })
    }
    for (const wsId of this.live.keys()) this.sendHello(c, wsId)
  }

  /** Apresenta-se num workspace: prova que conhece o segredo (HMAC da chave pública do outro). */
  private sendHello(c: Conn, wsId: string, reply = false): void {
    const l = this.live.get(wsId)
    if (!l?.access.secret || (!reply && c.helloSent.has(wsId))) return
    c.helloSent.add(wsId)
    send(c, { t: 'hello-ws', wsId, proof: proofFor(l.access.secret, c.socket.remotePublicKey), reply })
  }

  /**
   * Aplica uma alteração de outra pessoa, com backup antes quando é arriscada:
   * - a primeira sincronização da conexão, se trouxer algo que este computador não tem (é a
   *   mesclagem do que cada lado fez enquanto estavam desconectados);
   * - uma exclusão grande (muitos cards, fios, blueprints… de uma vez).
   */
  private applyRemote(c: Conn, wsId: string, doc: Y.Doc, update: Uint8Array): void {
    const first = !c.synced.has(wsId)
    c.synced.add(wsId)
    if (first && hasContent(doc) && bringsNew(doc, update) && this.throttle(`sync:${wsId}`, SYNC_BACKUP_EVERY)) this.host.backup(wsId, doc, 'sincronizar')
    // Exclusão grande: só vale guardar o estado de antes quando a alteração apaga bastante coisa no
    // Yjs (mover cards também "apaga" a posição antiga, por isso confere a contagem depois).
    let before: Uint8Array | null = null
    let countBefore = 0
    if (deletedStructs(update) >= BIG_DELETE) {
      before = Y.encodeStateAsUpdate(doc)
      countBefore = liveCount(doc)
    }
    Y.applyUpdate(doc, update, c)
    if (before && countBefore - liveCount(doc) >= BIG_DELETE && this.throttle(`del:${wsId}`, DELETE_BACKUP_EVERY)) {
      const tmp = new Y.Doc()
      Y.applyUpdate(tmp, before)
      this.host.backup(wsId, tmp, 'exclusao-recebida')
      tmp.destroy()
    }
  }

  private lastBackup = new Map<string, number>()
  /** No máximo um backup do mesmo tipo por intervalo (várias pessoas conectando juntas, por exemplo). */
  private throttle(key: string, ms: number): boolean {
    const now = Date.now()
    if (now - (this.lastBackup.get(key) ?? 0) < ms) return false
    this.lastBackup.set(key, now)
    return true
  }

  private onMessage(c: Conn, m: Msg): void {
    switch (m.t) {
      case 'hello-ws': {
        const l = this.live.get(m.wsId)
        if (!l) {
          // Ainda não está aberto aqui: guarda e responde quando abrir.
          if (!m.reply) c.helloWaiting.set(m.wsId, m.proof)
          return
        }
        c.helloWaiting.delete(m.wsId)
        // Só sincroniza quem prova que conhece o segredo deste workspace.
        if (!l.access.secret || m.proof !== proofFor(l.access.secret, this.swarm.keyPair.publicKey)) return
        // Só sincroniza com participantes ativos (quem foi removido é recusado pela chave).
        if (!authorized(l.doc, c.socket.remotePublicKey.toString('hex'))) return
        c.ws.add(m.wsId)
        // Sempre responde a uma apresentação (o outro pode ter reaberto o workspace e esquecido de nós).
        if (!m.reply) this.sendHello(c, m.wsId, true)
        send(c, { t: 'sv', wsId: m.wsId, sv: b64(Y.encodeStateVector(l.doc)) })
        // Versão do acesso: quem tiver a mais nova passa para o outro (ex.: código trocado offline).
        send(c, { t: 'access', wsId: m.wsId, inviteCode: l.access.inviteCode, epoch: l.access.epoch ?? 0 })
        const mine = this.myPresence.get(m.wsId)
        if (mine) send(c, { t: 'presence', wsId: m.wsId, p: mine })
        return
      }
      case 'sv': {
        const l = c.ws.has(m.wsId) ? this.live.get(m.wsId) : null
        if (l) send(c, { t: 'upd', wsId: m.wsId, data: b64(Y.encodeStateAsUpdate(l.doc, unb64(m.sv))) })
        return
      }
      case 'upd': {
        const l = c.ws.has(m.wsId) ? this.live.get(m.wsId) : null
        if (l) this.applyRemote(c, m.wsId, l.doc, unb64(m.data))
        return
      }
      case 'join':
        void this.onJoinRequest(c, m)
        return
      case 'access': {
        const l = this.live.get(m.wsId)
        if (!l || !c.ws.has(m.wsId) || m.epoch <= (l.access.epoch ?? 0) || !m.inviteCode) return
        void this.swarm.leave(topicOfInvite(l.access.inviteCode))
        l.access = { ...l.access, inviteCode: m.inviteCode, epoch: m.epoch }
        this.host.writeAccess(m.wsId, l.access)
        this.swarm.join(topicOfInvite(l.access.inviteCode), { server: true, client: false })
        return
      }
      case 'presence': {
        if (!c.ws.has(m.wsId)) return
        // Removido do grupo: para de sincronizar com ele (mesmo que volte a se conectar).
        const member = m.p && (this.live.get(m.wsId)?.doc.getMap('members') as Y.Map<Y.Map<unknown>> | undefined)?.get(m.p.memberId)
        if (member && member.get('removed')) {
          c.ws.delete(m.wsId)
          c.synced.delete(m.wsId)
          c.presence.delete(m.wsId)
          this.emitPresence(m.wsId)
          return
        }
        if (m.p) c.presence.set(m.wsId, m.p)
        else c.presence.delete(m.wsId)
        this.emitPresence(m.wsId)
        return
      }
      case 'join-wait':
        if (this.joining) this.joining.waiting = true
        this.joining?.progress('aguardando')
        return
      case 'join-ok': {
        const j = this.joining
        if (!j) return
        j.progress('baixando')
        const n = normalizeCode(j.code)
        const inviteCode = `FPLAN-${n.slice(0, 4)}-${n.slice(4, 8)}-${n.slice(8, 12)}`
        const result = this.host.importWorkspace(m.wsId, unb64(m.state), j.memberId, { secret: m.secret, inviteCode, epoch: m.epoch ?? 0 }, j.me)
        j.done(result.status === 'ok' ? { ...result, host: m.host } : result)
        return
      }
      case 'join-no':
        this.joining?.done({ status: m.reason })
        return
    }
  }

  /** Alguém pediu para entrar com um código: confere, pede aprovação (se ligada) e entrega a cópia. */
  private async onJoinRequest(c: Conn, m: Extract<Msg, { t: 'join' }>): Promise<void> {
    // O mesmo pedido chega várias vezes (quem pede reenvia): só trata um por vez de cada conexão.
    if (c.joinBusy) return
    c.joinBusy = true
    try {
      await this.handleJoinRequest(c, m)
    } finally {
      c.joinBusy = false
    }
  }

  private async handleJoinRequest(c: Conn, m: Extract<Msg, { t: 'join' }>): Promise<void> {
    const entry = [...this.live.entries()].find(([, l]) => l.access.inviteCode && normalizeCode(l.access.inviteCode) === m.code)
    // Não tenho a fábrica deste código: não respondo (só quem tem o código certo responde; sem
    // resposta, quem pediu continua procurando até achar alguém ou desistir).
    if (!entry) return
    const [wsId, l] = entry
    // Quem pede já está conectado e sincronizando este workspace: já é participante.
    if (c.ws.has(wsId)) return send(c, { t: 'join-no', reason: 'membro' })
    let ok = true
    if (this.host.requireApproval(l.doc)) {
      send(c, { t: 'join-wait' })
      const requestId = randomBytes(6).toString('hex')
      const req: JoinRequest = { requestId, wsId, wsName: String(l.doc.getMap('meta').get('name') ?? ''), name: m.name, color: m.color }
      ok = await new Promise<boolean>((resolve) => {
        this.pending.set(requestId, resolve)
        toRenderer(IPC.p2pRequest, req)
        // Quem pediu desistiu (fechou a conexão): o pedido some.
        c.socket.on('close', () => {
          if (this.pending.has(requestId)) {
            this.pending.delete(requestId)
            toRenderer(IPC.p2pRequestGone, requestId)
            resolve(false)
          }
        })
      })
    }
    if (!this.conns.has(c)) return
    if (!ok) return send(c, { t: 'join-no', reason: 'recusado' })
    // A entrega acontece por esta conexão: ela já fica autorizada a sincronizar (chave registrada).
    this.host.addMember(wsId, m.memberId, m.name, m.color, c.socket.remotePublicKey.toString('hex'))
    const me = String(l.doc.getMap('meta').get('name') ?? '')
    const hostName = [...(l.doc.getMap('members') as Y.Map<Y.Map<unknown>>).values()].map((x) => String(x.get('name') ?? '')).find(Boolean) ?? ''
    send(c, { t: 'join-ok', wsId, secret: l.access.secret, name: me, host: hostName, state: b64(Y.encodeStateAsUpdate(l.doc)), epoch: l.access.epoch ?? 0 })
  }

  /** Minha presença em cada workspace aberto (repassada a quem conectar depois). */
  private myPresence = new Map<string, Presence>()

  /** Onde estou e o ponteiro do mouse: vai para todos os conectados ao workspace. Não é salvo. */
  setPresence(wsId: string, p: Presence | null): void {
    // Saiu da tela mas continua na rede (compartilhado em segundo plano): volta à presença de fundo.
    if (!p && this.live.has(wsId)) p = this.backgroundPresence(wsId)
    if (p) this.myPresence.set(wsId, p)
    else this.myPresence.delete(wsId)
    for (const c of this.conns) if (c.ws.has(wsId)) send(c, { t: 'presence', wsId, p })
  }

  /** Online no grupo, mas sem estar vendo o workspace (sem aba, blueprint nem ponteiro). */
  private backgroundPresence(wsId: string): Presence | null {
    const me = this.host.myMember(wsId)
    return me ? { ...me, screen: 'fundo', blueprintId: null, cursor: null } : null
  }

  /** Lista de presença do workspace para a interface. */
  private emitPresence(wsId: string): void {
    const list: PeerPresence[] = []
    for (const c of this.conns) {
      const p = c.presence.get(wsId)
      if (p && c.ws.has(wsId)) list.push({ ...p, peer: c.socket.remotePublicKey.toString('hex').slice(0, 16) })
    }
    toRenderer(IPC.p2pPresence, wsId, list)
  }

  /** Participante removido: para de sincronizar com as conexões dele neste workspace. */
  drop(wsId: string, memberId: string): void {
    for (const c of this.conns) {
      if (!c.ws.has(wsId) || c.presence.get(wsId)?.memberId !== memberId) continue
      c.ws.delete(wsId)
      c.synced.delete(wsId)
      c.presence.delete(wsId)
    }
    this.emitPresence(wsId)
  }

  /** Quantos participantes estão conectados agora em cada workspace. */
  peers(wsId: string): number {
    return [...this.conns].filter((c) => c.ws.has(wsId)).length
  }

  destroy(): Promise<void> {
    return this._swarm ? this._swarm.destroy() : Promise.resolve()
  }
}
