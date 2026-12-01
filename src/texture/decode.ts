import type { RgbaImage } from "./compositor.js"

/** decodes an image file (png, jpg, ... whatever the browser supports, not tga) into straight alpha rgba pixels */
export async function decodeImage(blob: Blob): Promise<RgbaImage> {
    const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" })
    try {
        const canvas = document.createElement("canvas")
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const context = canvas.getContext("2d", { willReadFrequently: true })
        if (!context) {
            throw new Error("2d canvas is not available")
        }
        context.drawImage(bitmap, 0, 0)
        const { width, height, data } = context.getImageData(0, 0, bitmap.width, bitmap.height)
        return { width, height, data }
    } finally {
        bitmap.close()
    }
}
