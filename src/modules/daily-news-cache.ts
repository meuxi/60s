const DAY_MS = 86_400_000

export function isIssueDate(day: unknown): day is string {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day
}

export class DailyNewsCache<T extends { date: string }> {
  #items = new Map<string, T>()
  #first = ''
  readonly limit: number

  constructor(limit: number) {
    this.limit = limit
  }

  get first() {
    return this.#first
  }

  advance(last: string) {
    const first = new Date(Date.parse(last) - (this.limit - 1) * DAY_MS).toISOString().slice(0, 10)
    // A response started before the window advanced must not reopen an expired date.
    if (first <= this.#first) return
    this.#first = first
    for (const day of this.#items.keys()) {
      if (day < first) this.#items.delete(day)
    }
  }

  get(day: string) {
    return this.#items.get(day)
  }

  matches(day: string, item: T, wallDay: string) {
    return isIssueDate(day) && item.date === day && day >= this.#first && day <= wallDay
  }

  set(day: string, item: T, wallDay: string) {
    if (this.matches(day, item, wallDay)) this.#items.set(day, item)
  }
}
