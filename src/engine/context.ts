export type Context = Map<string, unknown>

export function createContext(): Context {
  return new Map()
}
