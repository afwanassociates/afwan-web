import { describe, expect, it } from 'vitest'
import { takaInWords } from '../amountInWords'

describe('takaInWords', () => {
  it.each([
    [0, 'Taka Zero Only'],
    [5, 'Taka Five Only'],
    [19, 'Taka Nineteen Only'],
    [45, 'Taka Forty-Five Only'],
    [100, 'Taka One Hundred Only'],
    [5000, 'Taka Five Thousand Only'],
    [50000, 'Taka Fifty Thousand Only'],
    [125000, 'Taka One Lakh Twenty-Five Thousand Only'],
    [394000, 'Taka Three Lakh Ninety-Four Thousand Only'],
    [2_69_000, 'Taka Two Lakh Sixty-Nine Thousand Only'],
    [1_00_00_000, 'Taka One Crore Only'],
    [
      12_34_56_789,
      'Taka Twelve Crore Thirty-Four Lakh Fifty-Six Thousand Seven Hundred Eighty-Nine Only',
    ],
    [49999.93, 'Taka Forty-Nine Thousand Nine Hundred Ninety-Nine and Ninety-Three Paisa Only'],
    [0.5, 'Taka Zero and Fifty Paisa Only'],
  ])('%s → %s', (amount, words) => {
    expect(takaInWords(amount)).toBe(words)
  })
})
