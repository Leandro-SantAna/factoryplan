// Tipos mínimos do Hyperswarm (o pacote não traz tipos).
declare module 'hyperswarm' {
  import { EventEmitter } from 'node:events'
  export default class Hyperswarm extends EventEmitter {
    constructor(opts?: Record<string, unknown>)
    keyPair: { publicKey: Buffer; secretKey: Buffer }
    join(topic: Buffer, opts?: { server?: boolean; client?: boolean }): { flushed: () => Promise<void>; refresh: (opts?: { server?: boolean; client?: boolean }) => Promise<void> }
    leave(topic: Buffer): Promise<void>
    flush(): Promise<void>
    destroy(): Promise<void>
  }
}
