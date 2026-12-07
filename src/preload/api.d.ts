import type { FactoryPlanApi } from '../shared/types'

declare global {
  interface Window {
    factoryplan: FactoryPlanApi
  }
}

export {}
