// Desfazer/refazer (Ctrl+Z / Ctrl+Y) das SUAS alterações no workspace (plano.md, decisão 13).
// O Yjs só registra as transações feitas aqui (origem null); o que chega de outros participantes
// (origem 'main') não entra na pilha e não é desfeito.
import * as Y from 'yjs'

/** Quantas ações dá para desfazer no workspace. */
export const MAX_UNDO = 10
/** Na prévia do planejador (só sua, com muitos ajustes seguidos), dá para voltar mais. */
export const MAX_UNDO_PREVIEW = 50

export function createHistory(doc: Y.Doc, max = MAX_UNDO): Y.UndoManager {
  const um = new Y.UndoManager([doc.getMap('cards'), doc.getMap('links'), doc.getMap('groups'), doc.getMap('blueprints'), doc.getMap('folders'), doc.getMap('stations'), doc.getMap('trains')], {
    // Alterações seguidas em menos de 400 ms viram uma ação só (ex.: soltar um grupo de cards).
    captureTimeout: 400
  })
  um.on('stack-item-added', (e: { type: 'undo' | 'redo' }) => {
    if (e.type === 'undo') while (um.undoStack.length > max) um.undoStack.shift()
  })
  return um
}

export type HistoryResult = 'ok' | 'vazio' | 'conflito'

/**
 * Desfaz (ou refaz) a última ação. Se nada mudou no documento, o que você alterou foi mudado ou
 * removido depois por outra pessoa e não dá para voltar: 'conflito'.
 */
export function stepHistory(um: Y.UndoManager, doc: Y.Doc, redo = false): HistoryResult {
  if (!(redo ? um.canRedo() : um.canUndo())) return 'vazio'
  // O Yjs só avisa "stack-item-popped" quando a ação teve efeito no documento.
  let applied = false
  const onPopped = () => (applied = true)
  um.on('stack-item-popped', onPopped)
  // O Yjs, ao encontrar uma ação que não tem mais efeito, pula para a anterior sem avisar. Para
  // cada Ctrl+Z tratar exatamente uma ação, deixa só a do topo na pilha durante o desfazer.
  const stack = redo ? um.redoStack : um.undoStack
  const rest = stack.slice(0, -1)
  if (redo) {
    um.redoStack = stack.slice(-1)
    um.redo()
    um.redoStack = [...rest, ...um.redoStack]
  } else {
    um.undoStack = stack.slice(-1)
    um.undo()
    um.undoStack = [...rest, ...um.undoStack]
  }
  um.off('stack-item-popped', onPopped)
  void doc
  return applied ? 'ok' : 'conflito'
}
