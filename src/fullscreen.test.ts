import { describe, expect, it, vi } from "vitest"
import { createFullscreen, type FullscreenDocument } from "./fullscreen.js"

/** document with a Fullscreen API that switches immediately */
function fakeDocument(enabled = true) {
    const listeners = new Set<() => void>()
    const doc = {
        fullscreenEnabled: enabled,
        fullscreenElement: null as unknown,
        exitFullscreen: vi.fn(async () => {
            doc.fullscreenElement = null
            listeners.forEach(l => l())
        }),
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener)
    }
    const element = {
        requestFullscreen: vi.fn(async () => {
            doc.fullscreenElement = element
            listeners.forEach(l => l())
        })
    }
    return { doc: doc as typeof doc & FullscreenDocument, element, listeners }
}

describe("createFullscreen", () => {
    it("toggles and reports the changes", async () => {
        const { doc, element } = fakeDocument()
        const onChange = vi.fn()
        const fullscreen = createFullscreen(element, onChange, doc)
        expect(fullscreen.supported).toBe(true)
        expect(fullscreen.isActive()).toBe(false)

        await fullscreen.set()
        expect(element.requestFullscreen).toHaveBeenCalledOnce()
        expect(fullscreen.isActive()).toBe(true)
        expect(onChange).toHaveBeenLastCalledWith(true)

        await fullscreen.set()
        expect(doc.exitFullscreen).toHaveBeenCalledOnce()
        expect(fullscreen.isActive()).toBe(false)
        expect(onChange).toHaveBeenLastCalledWith(false)
        expect(onChange).toHaveBeenCalledTimes(2)
    })

    it("does nothing if the state already matches", async () => {
        const { doc, element } = fakeDocument()
        const fullscreen = createFullscreen(element, undefined, doc)
        await fullscreen.set(false)
        expect(doc.exitFullscreen).not.toHaveBeenCalled()
        await fullscreen.set(true)
        await fullscreen.set(true)
        expect(element.requestFullscreen).toHaveBeenCalledOnce()
    })

    it("notices when the user leaves fullscreen (Esc)", async () => {
        const { doc, element, listeners } = fakeDocument()
        const onChange = vi.fn()
        const fullscreen = createFullscreen(element, onChange, doc)
        await fullscreen.set(true)
        doc.fullscreenElement = null
        listeners.forEach(l => l())
        expect(fullscreen.isActive()).toBe(false)
        expect(onChange).toHaveBeenLastCalledWith(false)
    })

    it("treats another fullscreen element as not active", async () => {
        const { doc, element } = fakeDocument()
        const fullscreen = createFullscreen(element, undefined, doc)
        doc.fullscreenElement = {} as Element
        expect(fullscreen.isActive()).toBe(false)
        await fullscreen.set(true)
        expect(element.requestFullscreen).toHaveBeenCalledOnce()
    })

    it("rejects without support", async () => {
        const { doc, element } = fakeDocument(false)
        const fullscreen = createFullscreen(element, undefined, doc)
        expect(fullscreen.supported).toBe(false)
        await expect(fullscreen.set(true)).rejects.toThrow("not supported")
        expect(element.requestFullscreen).not.toHaveBeenCalled()
    })

    it("leaves fullscreen and stops listening on dispose", async () => {
        const { doc, element, listeners } = fakeDocument()
        const fullscreen = createFullscreen(element, undefined, doc)
        await fullscreen.set(true)
        fullscreen.dispose()
        expect(doc.exitFullscreen).toHaveBeenCalledOnce()
        expect(listeners.size).toBe(0)
    })

    it("does not leave the fullscreen of another element on dispose", () => {
        const { doc, element } = fakeDocument()
        const fullscreen = createFullscreen(element, undefined, doc)
        doc.fullscreenElement = {} as Element
        fullscreen.dispose()
        expect(doc.exitFullscreen).not.toHaveBeenCalled()
    })
})
