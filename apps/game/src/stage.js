/**
 * The size of the picture: the room the page really has. The window's `resize` event comes too early for that in some browsers on
 * iPhones: when their bars shrink, `innerHeight` still says what it was before.
 */
export function createStage(element, { ResizeObserver }) {
  let isStale = true;
  const stage = {
    width: 0,
    height: 0,
    /** Call before a frame is drawn. True when the size changed since the last time. */
    measure() {
      if (!isStale) return false;
      isStale = false;
      const { clientWidth, clientHeight } = element;
      if (!clientWidth || !clientHeight || (clientWidth === stage.width && clientHeight === stage.height)) return false;
      Object.assign(stage, { width: clientWidth, height: clientHeight });
      return true;
    },
  };
  new ResizeObserver(() => { isStale = true; }).observe(element);
  return stage;
}
