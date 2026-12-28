export function lockBodyScroll(): () => void {
  const body = document.body;
  const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
  const prevOverflow = body.style.overflow;
  const prevPaddingRight = body.style.paddingRight;
  const currentPadding = parseFloat(window.getComputedStyle(body).paddingRight) || 0;

  body.style.overflow = "hidden";
  if (scrollbarWidth > 0) {
    body.style.paddingRight = `${currentPadding + scrollbarWidth}px`;
  }

  return () => {
    body.style.overflow = prevOverflow;
    body.style.paddingRight = prevPaddingRight;
  };
}
