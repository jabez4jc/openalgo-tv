import { z } from 'zod'
import './jitless'

test("on web zod checks without compiling code, which the app's policy (no eval) refuses", () => {
  expect(z.config().jitless).toBe(true)
  const Point = z.object({ x: z.number(), y: z.number() })
  const eval_ = jest.spyOn(globalThis, 'Function')
  expect(Point.parse({ x: 1, y: 2 })).toEqual({ x: 1, y: 2 })
  expect(eval_).not.toHaveBeenCalled()
})
