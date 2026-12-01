import { expect, test } from "vite-plus/test"
import { parseClientMsg, parseServerMsg } from "./messages.ts"

test("kick carries a goodnight seed only when it's a uint32", () => {
  expect(parseClientMsg({ type: "kick", clientId: "a", goodnight: 7 })).toEqual(
    { type: "kick", clientId: "a", goodnight: 7 },
  )
  for (const bad of [-1, 1.5, 2 ** 32, "7", null])
    expect(
      parseClientMsg({ type: "kick", clientId: "a", goodnight: bad }),
    ).toEqual({ type: "kick", clientId: "a" })
  expect(parseServerMsg({ type: "kicked", goodnight: 0 })).toEqual({
    type: "kicked",
    goodnight: 0,
  })
  expect(parseServerMsg({ type: "kicked" })).toEqual({ type: "kicked" })
})
