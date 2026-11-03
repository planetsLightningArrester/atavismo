import fs from 'fs'
import path from 'path'
import zlib from 'zlib'

/**
 * Checks whether a given file path is a GEDCOM 7.0 GEDZIP container (.gedz / .gdz)
 * or starts with the PK zip header signature.
 */
export function isGedzip(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.gedz' || ext === '.gdz') return true
  try {
    const fd = fs.openSync(filePath, 'r')
    const buf = Buffer.alloc(4)
    fs.readSync(fd, buf, 0, 4, 0)
    fs.closeSync(fd)
    return buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04
  } catch {
    return false
  }
}

/** Precomputed CRC32 table for fast checksumming */
const crcTable: number[] = (() => {
  const table: number[] = []
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function computeCrc32(buf: Buffer): number {
  if (typeof (zlib as unknown as { crc32?: (b: Buffer) => number }).crc32 === 'function') {
    return (zlib as unknown as { crc32: (b: Buffer) => number }).crc32(buf) >>> 0
  }
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ buf[i]) & 0xff]
  }
  return (crc ^ 0xffffffff) >>> 0
}

export interface UnpackedGedzip {
  gedcomContent: string
  gedcomFileName: string
  extractedFiles: string[]
  workingDir: string
}

/**
 * Extracts a GEDZIP archive into a target directory and returns the primary GEDCOM text content.
 */
export function unpackGedzip(zipPath: string, extractDir: string): UnpackedGedzip {
  if (!fs.existsSync(extractDir)) {
    fs.mkdirSync(extractDir, { recursive: true })
  }

  const buf = fs.readFileSync(zipPath)
  const eocdSig = Buffer.from([0x50, 0x4b, 0x05, 0x06])
  const eocdPos = buf.lastIndexOf(eocdSig)
  if (eocdPos === -1) {
    throw new Error('Invalid GEDZIP archive: End of Central Directory signature not found.')
  }

  const totalEntries = buf.readUInt16LE(eocdPos + 10)
  const cdOffset = buf.readUInt32LE(eocdPos + 16)

  const extractedFiles: string[] = []
  let gedcomContent = ''
  let gedcomFileName = ''

  let pos = cdOffset
  for (let i = 0; i < totalEntries; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break

    const method = buf.readUInt16LE(pos + 10)
    const compressedSize = buf.readUInt32LE(pos + 20)
    const fnLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localHeaderOffset = buf.readUInt32LE(pos + 42)

    pos += 46
    const filename = buf.toString('utf-8', pos, pos + fnLen)
    pos += fnLen + extraLen + commentLen

    // Skip directory entries
    if (filename.endsWith('/') || filename.endsWith('\\')) continue

    const lhFnLen = buf.readUInt16LE(localHeaderOffset + 26)
    const lhExtraLen = buf.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + lhFnLen + lhExtraLen
    const compressedData = buf.subarray(dataStart, dataStart + compressedSize)

    let fileData: Buffer
    if (method === 0) {
      fileData = compressedData
    } else if (method === 8) {
      fileData = zlib.inflateRawSync(compressedData)
    } else {
      throw new Error(`Unsupported compression method ${method} in GEDZIP entry: ${filename}`)
    }

    const outPath = path.join(extractDir, filename)
    const outDir = path.dirname(outPath)
    if (!fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true })
    }
    fs.writeFileSync(outPath, fileData)
    extractedFiles.push(filename)

    // Detect root GEDCOM file: standard specifies 'gedcom.ged' or the primary .ged file
    const lowerName = path.basename(filename).toLowerCase()
    if (lowerName === 'gedcom.ged' || lowerName.endsWith('.ged')) {
      if (gedcomContent.length === 0 || lowerName === 'gedcom.ged') {
        gedcomContent = fileData.toString('utf-8')
        gedcomFileName = filename
      }
    }
  }

  if (gedcomContent.length === 0) {
    throw new Error('Invalid GEDZIP archive: no GEDCOM data file (.ged) found inside container.')
  }

  return {
    gedcomContent,
    gedcomFileName,
    extractedFiles,
    workingDir: extractDir
  }
}

/**
 * Packages a GEDCOM data string and optional media directory into a standard .gedz container.
 */
export function packGedzip(outputPath: string, gedcomContent: string, mediaDir?: string): void {
  const files: Array<{ name: string, data: Buffer }> = []

  // Primary GEDCOM dataset file per GEDCOM 7.0 spec
  files.push({
    name: 'gedcom.ged',
    data: Buffer.from(gedcomContent, 'utf-8')
  })

  // Collect files from media directory if present
  if (typeof mediaDir === 'string' && fs.existsSync(mediaDir)) {
    const collectFiles = (currentDir: string, relPrefix: string = 'media/'): void => {
      const items = fs.readdirSync(currentDir, { withFileTypes: true })
      for (const item of items) {
        const fullPath = path.join(currentDir, item.name)
        if (item.isDirectory()) {
          collectFiles(fullPath, `${relPrefix}${item.name}/`)
        } else if (item.isFile()) {
          files.push({
            name: `${relPrefix}${item.name}`,
            data: fs.readFileSync(fullPath)
          })
        }
      }
    }
    collectFiles(mediaDir)
  }

  const localHeaders: Buffer[] = []
  const centralDirs: Buffer[] = []
  let offset = 0

  for (const f of files) {
    const fnBytes = Buffer.from(f.name.replace(/\\/g, '/'), 'utf-8')
    const compressed = zlib.deflateRawSync(f.data)
    const crc = computeCrc32(f.data)

    const lh = Buffer.alloc(30 + fnBytes.length + compressed.length)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(20, 4) // version needed
    lh.writeUInt16LE(0x0800, 6) // UTF-8 filename flag
    lh.writeUInt16LE(8, 8) // Deflate compression
    lh.writeUInt16LE(0, 10) // mod time
    lh.writeUInt16LE(0, 12) // mod date
    lh.writeUInt32LE(crc, 14)
    lh.writeUInt32LE(compressed.length, 18)
    lh.writeUInt32LE(f.data.length, 22)
    lh.writeUInt16LE(fnBytes.length, 26)
    lh.writeUInt16LE(0, 28) // extra field length
    fnBytes.copy(lh, 30)
    compressed.copy(lh, 30 + fnBytes.length)
    localHeaders.push(lh)

    const cd = Buffer.alloc(46 + fnBytes.length)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4) // version made by
    cd.writeUInt16LE(20, 6) // version needed
    cd.writeUInt16LE(0x0800, 8) // UTF-8 flag
    cd.writeUInt16LE(8, 10) // Deflate
    cd.writeUInt16LE(0, 12)
    cd.writeUInt16LE(0, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(compressed.length, 20)
    cd.writeUInt32LE(f.data.length, 24)
    cd.writeUInt16LE(fnBytes.length, 28)
    cd.writeUInt16LE(0, 30) // extra len
    cd.writeUInt16LE(0, 32) // comment len
    cd.writeUInt16LE(0, 34) // disk num
    cd.writeUInt16LE(0, 36) // internal attr
    cd.writeUInt32LE(0, 38) // external attr
    cd.writeUInt32LE(offset, 42) // local header offset
    fnBytes.copy(cd, 46)
    centralDirs.push(cd)

    offset += lh.length
  }

  const cdData = Buffer.concat(centralDirs)
  const cdOffset = offset
  const cdSize = cdData.length

  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4) // disk
  eocd.writeUInt16LE(0, 6) // disk start
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cdSize, 12)
  eocd.writeUInt32LE(cdOffset, 16)
  eocd.writeUInt16LE(0, 20) // comment len

  const finalZip = Buffer.concat([...localHeaders, cdData, eocd])
  const outDir = path.dirname(outputPath)
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true })
  }
  fs.writeFileSync(outputPath, finalZip)
}
