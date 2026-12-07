/** the parts of the Fullscreen API that are used, `document` in the browser */
export type FullscreenDocument = Pick<Document, "fullscreenEnabled" | "fullscreenElement" | "exitFullscreen"
    | "addEventListener" | "removeEventListener">

export type Fullscreen = {
    /** whether the browser allows fullscreen (not on iPhones, not in iframes without `allowfullscreen`) */
    readonly supported: boolean
    /** whether the element is currently fullscreen */
    isActive(): boolean
    /**
     * shows the element fullscreen (true), leaves it (false) or toggles it (no argument),
     * has to be called from a user gesture to enter fullscreen
     */
    set(enabled?: boolean): Promise<void>
    /** stops listening and leaves fullscreen if the element is fullscreen */
    dispose(): void
}

/** fullscreen of a single element, `onChange` is called when it enters or leaves fullscreen (also by Esc) */
export function createFullscreen(element: Pick<Element, "requestFullscreen">, onChange?: (active: boolean) => void,
    doc: FullscreenDocument = document): Fullscreen {
    const supported = !!doc.fullscreenEnabled
    const isActive = () => doc.fullscreenElement === element

    let active = isActive()
    const onFullscreenChange = () => {
        const now = isActive()
        if (now !== active) {
            active = now
            onChange?.(now)
        }
    }
    doc.addEventListener("fullscreenchange", onFullscreenChange)

    const set = async (enabled = !isActive()) => {
        if (enabled === isActive()) {
            return
        }
        if (!enabled) {
            await doc.exitFullscreen()
        } else if (!supported) {
            throw new Error("fullscreen is not supported")
        } else {
            // replaces another element that is fullscreen
            await element.requestFullscreen({ navigationUI: "hide" })
        }
    }

    const dispose = () => {
        doc.removeEventListener("fullscreenchange", onFullscreenChange)
        if (isActive()) {
            doc.exitFullscreen().catch(() => {})
        }
    }

    return { supported, isActive, set, dispose }
}

const ICON_ENTER = "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"
const ICON_EXIT = "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"

/**
 * button in the top right corner of the view that toggles fullscreen,
 * appended last to the container so that it stays above the other overlays (e.g. the touch controls)
 */
export function createFullscreenButton(container: HTMLElement, toggle: () => void): { update(active: boolean): void } {
    const button = document.createElement("button")
    button.type = "button"
    button.style.cssText = "position:absolute;width:36px;height:36px;padding:6px;border:0;border-radius:4px;"
        + "right:calc(8px + env(safe-area-inset-right, 0px));top:calc(8px + env(safe-area-inset-top, 0px));"
        + "color:#fff;background:rgba(0,0,0,.55);cursor:pointer;touch-action:manipulation;"
        + "-webkit-tap-highlight-color:transparent"
    const svgNs = "http://www.w3.org/2000/svg"
    const svg = document.createElementNS(svgNs, "svg")
    svg.setAttribute("viewBox", "0 0 24 24")
    svg.setAttribute("width", "24")
    svg.setAttribute("height", "24")
    svg.style.display = "block"
    const path = document.createElementNS(svgNs, "path")
    path.setAttribute("fill", "none")
    path.setAttribute("stroke", "currentColor")
    path.setAttribute("stroke-width", "2")
    path.setAttribute("stroke-linecap", "round")
    path.setAttribute("stroke-linejoin", "round")
    svg.appendChild(path)
    button.appendChild(svg)
    button.addEventListener("click", toggle)
    container.appendChild(button)

    const update = (active: boolean) => {
        path.setAttribute("d", active ? ICON_EXIT : ICON_ENTER)
        const title = active ? "Exit fullscreen (F)" : "Fullscreen (F)"
        button.title = title
        button.setAttribute("aria-label", title)
        button.setAttribute("aria-pressed", String(active))
    }
    update(false)
    return { update }
}
