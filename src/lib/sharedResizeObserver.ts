/**
 * Singleton global de ResizeObserver y suscripción única a `document.fonts.ready`
 * para evitar instanciar decenas o cientos de observadores independientes en
 * GothicFrame y GothicSegmentedControl.
 */

export type SharedResizeCallback = (width: number, height: number) => void;

let listeners = new WeakMap<Element, SharedResizeCallback>();
const observedElements = new Set<Element>();
let sharedObserver: ResizeObserver | null = null;
let sharedObserverCtor: typeof ResizeObserver | undefined;
let subscribedFontSet: FontFaceSet | null = null;

function readElementBox(element: Element): { width: number; height: number } {
  const rect = element.getBoundingClientRect();
  return {
    width: rect.width,
    height: rect.height,
  };
}

function readEntryBox(entry: ResizeObserverEntry): { width: number; height: number } {
  const borderBox = Array.isArray(entry.borderBoxSize)
    ? entry.borderBoxSize[0]
    : entry.borderBoxSize;
  if (borderBox && borderBox.inlineSize > 0 && borderBox.blockSize > 0) {
    return {
      width: borderBox.inlineSize,
      height: borderBox.blockSize,
    };
  }
  return {
    width: entry.contentRect.width,
    height: entry.contentRect.height,
  };
}

function remeasureAllObservedElements(): void {
  observedElements.forEach((element) => {
    const callback = listeners.get(element);
    if (!callback) return;
    const { width, height } = readElementBox(element);
    if (width > 0 || height > 0) {
      callback(width, height);
    }
  });
}

function ensureFontsReadySubscription(): void {
  if (typeof document === 'undefined') return;
  const fonts = document.fonts;
  if (!fonts || subscribedFontSet === fonts) return;
  if (fonts.ready && typeof fonts.ready.then === 'function') {
    subscribedFontSet = fonts;
    fonts.ready.then(() => {
      remeasureAllObservedElements();
    });
  }
}

function handleResizeEntries(entries: ResizeObserverEntry[]): void {
  // Compatibilidad con mocks de pruebas que invocan el callback con entries vacío
  if (!entries || entries.length === 0) {
    observedElements.forEach((element) => {
      const callback = listeners.get(element);
      if (!callback) return;
      const { width, height } = readElementBox(element);
      callback(width, height);
    });
    return;
  }

  for (const entry of entries) {
    const { width, height } = readEntryBox(entry);
    if (entry.target) {
      const callback = listeners.get(entry.target);
      if (callback) {
        callback(width, height);
      }
    } else {
      // Compatibilidad con mocks sintéticos que no incluyen `entry.target`
      observedElements.forEach((element) => {
        const callback = listeners.get(element);
        if (callback) {
          callback(width, height);
        }
      });
    }
  }
}

function ensureSharedObserver(): ResizeObserver | null {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    return null;
  }

  const CurrentCtor = globalThis.ResizeObserver;
  if (sharedObserver && sharedObserverCtor === CurrentCtor) {
    return sharedObserver;
  }

  // Si en un entorno de pruebas se sustituye globalThis.ResizeObserver entre tests,
  // regeneramos el singleton con el constructor activo sin filtrar estado previo.
  if (sharedObserver) {
    try {
      sharedObserver.disconnect();
    } catch {
      // Ignorar errores de mocks desconectados
    }
    observedElements.clear();
    listeners = new WeakMap<Element, SharedResizeCallback>();
  }

  sharedObserverCtor = CurrentCtor;
  sharedObserver = new CurrentCtor(handleResizeEntries);
  return sharedObserver;
}

/**
 * Suscribe un elemento al único ResizeObserver global y a la suscripción global
 * de `document.fonts.ready`. Devuelve una función de limpieza para desuscribirlo.
 */
export function observeElementResize(
  element: Element,
  callback: SharedResizeCallback
): () => void {
  ensureFontsReadySubscription();
  const observer = ensureSharedObserver();

  listeners.set(element, callback);
  observedElements.add(element);
  observer?.observe(element);

  return () => {
    if (listeners.get(element) === callback) {
      listeners.delete(element);
      observedElements.delete(element);
      if (observer && sharedObserver === observer) {
        observer.unobserve(element);
      }
    }
  };
}
