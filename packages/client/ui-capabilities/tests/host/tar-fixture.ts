/** Shared USTAR test-fixture entry generation. */

/** One USTAR entry (the shape GitHub codeload emits); body null = directory. */
export function tarEntry(name: string, body: Buffer | null, type = body === null ? '5' : '0'): Buffer {
  const header = Buffer.alloc(512)
  const size = body === null ? 0 : body.length
  header.write(name, 0, 'utf8')
  header.write('0000644\0', 100, 'utf8')
  header.write('0000000\0', 108, 'utf8')
  header.write('0000000\0', 116, 'utf8')
  header.write(size.toString(8).padStart(11, '0') + '\0', 124, 'utf8')
  header.write('00000000000\0', 136, 'utf8')
  header.write('        ', 148, 'utf8')
  header.write(type, 156, 'utf8')
  header.write('ustar\0', 257, 'utf8')
  header.write('00', 263, 'utf8')
  let sum = 0
  for (const byte of header) sum += byte
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'utf8')
  const pad = (512 - (size % 512)) % 512
  return Buffer.concat([header, body === null ? Buffer.alloc(0) : body, Buffer.alloc(pad)])
}
