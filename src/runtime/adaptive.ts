// Count only active frames. Occasional shader compilation should not change quality.
export function frameBudget() {
  let duration = 0,
    count = 0,
    slow = 0
  function reset() {
    duration = count = slow = 0
  }
  return {
    reset,
    overloaded(ms: number) {
      if (ms <= 0 || ms > 500) {
        reset()
        return false
      }
      duration += ms
      count++
      if (ms > 22) slow++
      if (duration < 3000 || count < 24) return false
      const overloaded = slow / count > 0.7
      reset()
      return overloaded
    },
  }
}
