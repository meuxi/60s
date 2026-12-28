import assert from 'node:assert/strict'
import test from 'node:test'
import { DailyNewsCache, isIssueDate } from '../src/modules/daily-news-cache.ts'

test('daily cache removes the 31st issue and rejects late, future and mismatched responses', () => {
  const cache = new DailyNewsCache(30)
  const latest = '2024-03-01'
  cache.advance(latest)
  assert.equal(cache.first, '2024-02-01')
  for (const day of ['2024-01-31', '2024-02-01', '2024-02-29', latest, '2024-03-02']) {
    cache.set(day, { date: day }, latest)
  }
  assert.equal(cache.get('2024-01-31'), undefined)
  assert.equal(cache.get('2024-03-02'), undefined)
  assert.equal(cache.get('2024-02-01')?.date, '2024-02-01')
  assert.equal(cache.get('2024-02-29')?.date, '2024-02-29')
  cache.advance('2024-03-02')
  cache.advance(latest)
  cache.set('2024-02-01', { date: '2024-02-01' }, latest)
  cache.set('2024-02-03', { date: '2024-02-02' }, latest)
  assert.equal(cache.first, '2024-02-02')
  assert.equal(cache.get('2024-02-01'), undefined)
  assert.equal(cache.get('2024-02-03'), undefined)
  assert.equal(cache.get(latest)?.date, latest)
  assert.equal(isIssueDate('2024-02-30'), false)
})

test('RSS keeps only the seven dates it publishes', () => {
  const cache = new DailyNewsCache(7)
  const latest = '2024-03-02'
  cache.advance(latest)
  assert.equal(cache.first, '2024-02-25')
  cache.set('2024-02-25', { date: '2024-02-25' }, latest)
  assert.ok(cache.get('2024-02-25'))
  cache.advance('2024-03-03')
  cache.set('2024-02-25', { date: '2024-02-25' }, latest)
  assert.equal(cache.get('2024-02-25'), undefined)
})
