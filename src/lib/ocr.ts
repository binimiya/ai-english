import { PSM, createWorker } from 'tesseract.js'

type TessWorker = Awaited<ReturnType<typeof createWorker>>

let worker: TessWorker | null = null
let progressCb: ((p: number) => void) | null = null

export async function ocrImage(blob: Blob, onProgress?: (p: number) => void): Promise<string> {
  progressCb = onProgress ?? null
  if (!worker) {
    worker = await createWorker('eng', undefined, {
      logger: (m) => {
        if (m.status === 'recognizing text') progressCb?.(m.progress)
      },
    })
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK })
  }
  const result = await worker.recognize(blob)
  return result.data.text
}

export async function terminateOcr(): Promise<void> {
  if (worker) {
    await worker.terminate()
    worker = null
  }
}
