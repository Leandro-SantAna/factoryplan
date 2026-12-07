// Tipos mínimos: serve para os dados de exemplo e para os dados reais do workspace.
type Station = { id: string; pos?: { x: number; y: number } | null }
type Train = { route: string[] }

export const PILL_W = 150
export const PILL_H = 40

type Pos = { x: number; y: number }

// Estações vizinhas = paradas consecutivas em alguma rota (incluindo a volta ao início).
function neighbors(id: string, trains: Train[]): string[] {
  const out = new Set<string>()
  for (const t of trains) {
    const n = t.route.length
    t.route.forEach((sid, i) => {
      if (sid !== id) return
      if (n > 1) {
        out.add(t.route[(i + 1) % n])
        out.add(t.route[(i - 1 + n) % n])
      }
    })
  }
  out.delete(id)
  return [...out]
}

const overlaps = (a: Pos, b: Pos) => Math.abs(a.x - b.x) < PILL_W + 30 && Math.abs(a.y - b.y) < PILL_H + 30

// Parte híbrida do mapa: estação com posição salva fica onde está; estação sem posição
// (recém-criada) aparece perto das vizinhas de rota, num lugar livre. Depois de
// arrastada, a posição passa a ser salva no workspace.
export function placeStations(stations: Station[], trains: Train[]): Record<string, Pos> {
  const placed: Record<string, Pos> = {}
  for (const s of stations) if (s.pos) placed[s.id] = s.pos

  const offsets: Pos[] = [
    { x: 210, y: 0 },
    { x: 0, y: 90 },
    { x: -210, y: 0 },
    { x: 0, y: -90 },
    { x: 210, y: 90 },
    { x: -210, y: 90 },
    { x: 210, y: -90 },
    { x: -210, y: -90 }
  ]

  for (const s of stations) {
    if (placed[s.id]) continue
    const near = neighbors(s.id, trains)
      .map((id) => placed[id])
      .filter(Boolean)
    const taken = Object.values(placed)

    let base: Pos
    if (near.length) {
      base = { x: near.reduce((a, p) => a + p.x, 0) / near.length, y: near.reduce((a, p) => a + p.y, 0) / near.length }
    } else {
      const maxX = taken.length ? Math.max(...taken.map((p) => p.x)) : 0
      base = { x: maxX, y: 0 }
    }

    let spot = { x: base.x + offsets[0].x, y: base.y }
    for (let ring = 1; ring <= 4; ring++) {
      const found = offsets.map((o) => ({ x: base.x + o.x * ring, y: base.y + o.y * ring })).find((c) => !taken.some((p) => overlaps(p, c)))
      if (found) {
        spot = found
        break
      }
    }
    placed[s.id] = spot
  }
  return placed
}
