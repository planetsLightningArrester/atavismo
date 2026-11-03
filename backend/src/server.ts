import fs from 'fs'
import path from 'path'
import { Print, color } from 'printaeu'
import { app, type BrowserWindow, ipcMain, dialog, shell } from 'electron'
import { type Update, getUpdates, installUpdate } from './update'
import { DataServerResponse, GedcomParser, GedcomSerializer, type GedcomData } from './types'
import { isGedzip, unpackGedzip, packGedzip } from './gedcom/bundle'

let activeWorkingDir: string | undefined

const logDir = app.getPath('logs')

const info = Print.create()
info.preAppend(`[${color.green}SERV${color.reset}] [${color.cyan}INFO${color.reset}] `)
info.logToFile(path.join(logDir, 'app.log'))

const warn = Print.create()
warn.preAppend(`[${color.green}SERV${color.reset}] [${color.yellow}WARN${color.reset}] `)
warn.logToFile(path.join(logDir, 'app.log'))

const err = Print.create()
err.preAppend(`[${color.green}SERV${color.reset}] [${color.red}ERROR${color.reset}] `)
err.logToFile(path.join(logDir, 'app.log'))

class BasicError {
  message: string
  name = 'BasicError'
  constructor(message: string) {
    this.message = message
  }
}

/**
 * Decodes a raw file buffer into a UTF-8 string, automatically handling UTF-16 LE
 * and UTF-16 BE encodings (commonly emitted by Windows genealogy software with `1 CHAR UNICODE`).
 */
export function decodeGedcomBuffer(buf: Buffer): string {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le')
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const body = buf.subarray(2)
    const swapped = Buffer.allocUnsafe(body.length)
    for (let i = 0; i + 1 < body.length; i += 2) {
      swapped[i] = body[i + 1]
      swapped[i + 1] = body[i]
    }
    return swapped.toString('utf16le')
  }
  if (buf.length >= 4 && buf[0] !== 0x00 && buf[1] === 0x00 && buf[2] !== 0x00 && buf[3] === 0x00) {
    return buf.toString('utf16le')
  }
  if (buf.length >= 4 && buf[0] === 0x00 && buf[1] !== 0x00 && buf[2] === 0x00 && buf[3] !== 0x00) {
    const swapped = Buffer.allocUnsafe(buf.length)
    for (let i = 0; i + 1 < buf.length; i += 2) {
      swapped[i] = buf[i + 1]
      swapped[i + 1] = buf[i]
    }
    return swapped.toString('utf16le')
  }
  return buf.toString('utf-8')
}

/**
 * Finds the bundled sample data file path across development, test, and packaged ASAR environments.
 */
function findSampleDataPath(): string | undefined {
  const candidatePaths = [
    path.join(process.resourcesPath, 'sample.gedcom'),
    path.join(__dirname, '..', '..', 'sample.gedcom'),
    path.join(process.cwd(), 'sample.gedcom'),
    path.join(app.getAppPath(), 'sample.gedcom'),
    path.join(app.getAppPath(), '..', 'sample.gedcom')
  ]

  for (const p of candidatePaths) {
    if (fs.existsSync(p)) {
      return p
    }
  }
  return undefined
}

/**
 * Starts an IPC server to communicate with the client.
 * @param win an Electron `BrowserWindow`
 */
export async function server(win: BrowserWindow): Promise<void> {
  ipcMain.on('gedcom-data', async (_, ...args) => {
    const input: unknown = args[0]

    if (typeof input !== 'string') {
      const error = new BasicError(`Invalid input of type '${typeof input}'`)
      err.log(error.message)
      win.webContents.send('gedcom-data', new DataServerResponse(error, undefined))
      return
    }

    let fileContent = ''
    if (input === 'SAMPLE' || input === '__SAMPLE__') {
      const samplePath = findSampleDataPath()
      if (samplePath === undefined) {
        const error = new BasicError('Sample GEDCOM dataset file was not found')
        err.log(error.message)
        win.webContents.send('gedcom-data', new DataServerResponse(error, undefined))
        return
      }
      try {
        fileContent = decodeGedcomBuffer(fs.readFileSync(samplePath))
      } catch (error: unknown) {
        const msg = `Error reading sample file: ${error instanceof Error ? error.message : String(error)}`
        err.log(msg)
        win.webContents.send('gedcom-data', new DataServerResponse(new BasicError(msg), undefined))
        return
      }
    } else {
      // Only accept raw GEDCOM text content over IPC; reject arbitrary disk paths
      fileContent = input
    }

    try {
      info.log(`Parsing GEDCOM content (${fileContent.length} chars)`)
      const parsed = GedcomParser.parse(fileContent)
      if (parsed.individuals.length === 0 && parsed.families.length === 0) {
        const emptyErr = new BasicError('Invalid or empty GEDCOM content: no individuals or families found.')
        warn.log(emptyErr.message)
        win.webContents.send('gedcom-data', new DataServerResponse(emptyErr, undefined))
        return
      }
      info.log(`Successfully parsed ${parsed.individuals.length} individuals and ${parsed.families.length} families`)
      win.webContents.send('gedcom-data', new DataServerResponse(undefined, parsed))
    } catch (error: unknown) {
      const msg = `Error parsing GEDCOM data: ${error instanceof Error ? error.message : String(error)}`
      err.log(msg)
      win.webContents.send('gedcom-data', new DataServerResponse(new BasicError(msg), undefined))
    }
  })

  const loadGedcomFile = (selectedPath: string, resultEvent: string): void => {
    try {
      let fileContent: string

      if (isGedzip(selectedPath)) {
        const extractDir = path.join(app.getPath('temp'), `atavismo_bundle_${Date.now()}`)
        const unpacked = unpackGedzip(selectedPath, extractDir)
        fileContent = unpacked.gedcomContent
        activeWorkingDir = unpacked.workingDir
        info.log(`Unpacked GEDZIP package from ${selectedPath} into ${extractDir}`)
      } else {
        fileContent = decodeGedcomBuffer(fs.readFileSync(selectedPath))
        activeWorkingDir = path.dirname(selectedPath)
      }

      const parsed = GedcomParser.parse(fileContent)
      if (parsed.individuals.length === 0 && parsed.families.length === 0) {
        const emptyErr = new BasicError('Invalid or empty GEDCOM file: no individuals or families found.')
        warn.log(emptyErr.message)
        win.webContents.send(resultEvent, {
          canceled: false,
          filePath: selectedPath,
          data: new DataServerResponse(emptyErr, undefined)
        })
        return
      }

      // Resolve relative media paths against active working directory
      if (typeof activeWorkingDir === 'string') {
        for (const m of Object.values(parsed.media)) {
          if (typeof m.filePath === 'string' && m.filePath.length > 0 && !path.isAbsolute(m.filePath)) {
            m.filePath = path.resolve(activeWorkingDir, m.filePath)
          }
        }
      }

      win.webContents.send(resultEvent, {
        canceled: false,
        filePath: selectedPath,
        data: new DataServerResponse(undefined, parsed)
      })
    } catch (error: unknown) {
      const msg = `Dialog error: ${error instanceof Error ? error.message : String(error)}`
      err.log(msg)
      win.webContents.send(resultEvent, {
        canceled: false,
        data: new DataServerResponse(new BasicError(msg), undefined)
      })
    }
  }

  ipcMain.on('dialog-open-file', async () => {
    try {
      const result = await dialog.showOpenDialog(win, {
        title: 'Open GEDCOM File or Package',
        properties: ['openFile'],
        filters: [
          { name: 'GEDCOM Datasets & Packages (*.ged, *.gedz, *.gdz, *.gedcom)', extensions: ['ged', 'gedz', 'gdz', 'gedcom', 'data', 'txt'] },
          { name: 'GEDZIP Packages (*.gedz, *.gdz)', extensions: ['gedz', 'gdz'] },
          { name: 'All Files (*.*)', extensions: ['*'] }
        ]
      })

      if (result.canceled || result.filePaths.length === 0) {
        win.webContents.send('dialog-open-file-result', { canceled: true })
        return
      }

      loadGedcomFile(result.filePaths[0], 'dialog-open-file-result')
    } catch (error: unknown) {
      const msg = `Dialog error: ${error instanceof Error ? error.message : String(error)}`
      err.log(msg)
      win.webContents.send('dialog-open-file-result', {
        canceled: false,
        data: new DataServerResponse(new BasicError(msg), undefined)
      })
    }
  })

  ipcMain.on('open-file-path', (_, targetPath: string) => {
    if (typeof targetPath !== 'string' || targetPath.trim().length === 0) {
      win.webContents.send('open-file-path-result', { canceled: true })
      return
    }
    loadGedcomFile(targetPath, 'open-file-path-result')
  })

  ipcMain.on('dialog-pick-media', async () => {
    try {
      const result = await dialog.showOpenDialog(win, {
        title: 'Select Multimedia File',
        properties: ['openFile'],
        filters: [
          { name: 'Multimedia Files (*.jpg, *.png, *.webp, *.pdf, *.mp3, *.mp4)', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'pdf', 'mp3', 'wav', 'mp4'] },
          { name: 'All Files (*.*)', extensions: ['*'] }
        ]
      })
      if (result.canceled || result.filePaths.length === 0) {
        win.webContents.send('dialog-pick-media-result', { canceled: true })
        return
      }
      const selectedPath = result.filePaths[0]
      const ext = path.extname(selectedPath).replace('.', '').toUpperCase()
      const title = path.basename(selectedPath, path.extname(selectedPath))
      win.webContents.send('dialog-pick-media-result', {
        canceled: false,
        filePath: selectedPath,
        format: ext,
        title
      })
    } catch (error: unknown) {
      const msg = `Media dialog error: ${error instanceof Error ? error.message : String(error)}`
      err.log(msg)
      win.webContents.send('dialog-pick-media-result', {
        canceled: true,
        error: msg
      })
    }
  })

  ipcMain.on('dialog-save-file', async (_, defaultName?: string) => {
    try {
      const result = await dialog.showSaveDialog(win, {
        title: 'Save GEDCOM File or Package',
        defaultPath: typeof defaultName === 'string' && defaultName.length > 0 ? defaultName : 'family_tree.ged',
        filters: [
          { name: 'GEDCOM Files (*.ged, *.gedcom)', extensions: ['ged', 'gedcom'] },
          { name: 'GEDZIP Project Package (*.gedz, *.gdz)', extensions: ['gedz', 'gdz'] },
          { name: 'All Files (*.*)', extensions: ['*'] }
        ]
      })
      win.webContents.send('dialog-save-file-result', {
        canceled: result.canceled,
        filePath: result.filePath
      })
    } catch (error: unknown) {
      const msg = `Save dialog error: ${error instanceof Error ? error.message : String(error)}`
      err.log(msg)
      win.webContents.send('dialog-save-file-result', {
        canceled: true,
        error: msg
      })
    }
  })

  ipcMain.on('save-gedcom-file', async (_, args: { filePath: string, content: string }) => {
    try {
      if (typeof args?.filePath !== 'string' || typeof args?.content !== 'string') {
        throw new Error('Invalid arguments passed to save-gedcom-file')
      }
      const isZip = isGedzip(args.filePath) || args.filePath.toLowerCase().endsWith('.gedz') || args.filePath.toLowerCase().endsWith('.gdz')
      if (isZip) {
        const mediaDir = typeof activeWorkingDir === 'string' ? path.join(activeWorkingDir, 'media') : undefined
        packGedzip(args.filePath, args.content, mediaDir)
        info.log(`Successfully saved GEDZIP package (${args.content.length} characters) to ${args.filePath}`)
      } else {
        fs.writeFileSync(args.filePath, args.content, 'utf-8')
        info.log(`Successfully saved GEDCOM file (${args.content.length} characters) to ${args.filePath}`)
      }
      win.webContents.send('save-gedcom-file-result', {
        success: true,
        filePath: args.filePath
      })
    } catch (error: unknown) {
      const msg = `Failed to save GEDCOM file: ${error instanceof Error ? error.message : String(error)}`
      err.log(msg)
      win.webContents.send('save-gedcom-file-result', {
        success: false,
        error: msg
      })
    }
  })

  ipcMain.on('open-path-in-os', async (_, filePath: string) => {
    try {
      if (typeof filePath === 'string' && filePath.trim().length > 0) {
        const error = await shell.openPath(filePath)
        win.webContents.send('open-path-in-os-result', error)
      } else {
        win.webContents.send('open-path-in-os-result', 'Invalid path')
      }
    } catch (err: unknown) {
      win.webContents.send('open-path-in-os-result', err instanceof Error ? err.message : String(err))
    }
  })

  ipcMain.on('gedcom-serialize', (_, data: GedcomData) => {
    try {
      const serialized = GedcomSerializer.serialize(data)
      win.webContents.send('gedcom-serialize-result', { success: true, content: serialized })
    } catch (error: unknown) {
      const msg = `Serialization error: ${error instanceof Error ? error.message : String(error)}`
      err.log(msg)
      win.webContents.send('gedcom-serialize-result', { success: false, error: msg })
    }
  })

  ipcMain.on('check-updates', async () => {
    win.webContents.send('update-results', await getUpdates())
  })

  ipcMain.on('proceed-with-update', async (_, ...args) => {
    try {
      const update: Update = args[0]
      await installUpdate(update)
    } catch (error: unknown) {
      err.log('Error on proceeding with the update')
      if (error instanceof Error) err.log(error.message)
      else err.log(error)
    }
  })
}
