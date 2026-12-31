const LINK_FOCUS_LONG_PRESS_MS = 520;

// Apple Pencil contact is reported as pointerType=pen or Touch.touchType=stylus.
// Keep finger/mouse timing unchanged, while giving Pencil a larger hold window
// so a slightly slow tap does not become a long press.
function getLongPressDelay(event, baseMs) {
  const pointerType = String(event?.pointerType || '').toLowerCase();
  const touch = (event?.touches && event.touches[0]) || (event?.changedTouches && event.changedTouches[0]);
  const touchType = String(touch?.touchType || '').toLowerCase();
  const isPencil = pointerType === 'pen' || pointerType === 'stylus' || touchType === 'stylus';
  return isPencil ? Math.min(Number(baseMs) + 220, 760) : Number(baseMs);
}

function prefersReducedMotion() {
  try {
    return typeof window !== "undefined"
      && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (_) {
    return false;
  }
}

function scrollElementIntoView(element, block = "start") {
  if (!element || typeof element.scrollIntoView !== "function") return false;
  element.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block });
  return true;
}

function hasSelectedTextWithin(element) {
  const selection = window.getSelection?.();
  if (!element || !selection || selection.isCollapsed) return false;
  for (let index = 0; index < selection.rangeCount; index += 1) {
    if (selection.getRangeAt(index).intersectsNode(element)) return true;
  }
  return false;
}

function suppressPressDefaults(event) {
  event.preventDefault();
  event.stopPropagation();
  window.getSelection?.()?.removeAllRanges?.();
}

function releasePressCapture(event) {
  event.preventDefault();
  event.stopPropagation();
  const target = event.currentTarget;
  if (target?.releasePointerCapture && event.pointerId !== undefined) {
    try {
      target.releasePointerCapture(event.pointerId);
    } catch (_) {
      // Pointer capture may already be released after cancel/leave.
    }
  }
  window.getSelection?.()?.removeAllRanges?.();
}

function isPointerOutsideTarget(event) {
  const rect = event?.currentTarget?.getBoundingClientRect?.();
  if (!rect || (rect.width === 0 && rect.height === 0)) return false;
  return Number.isFinite(event.clientX) && Number.isFinite(event.clientY) && (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

function handleQuickActionKeyboardEvent(event, action) {
  const isEnter = event.key === "Enter";
  const isSpace = event.key === " " || event.key === "Spacebar";
  if (!isEnter && !isSpace) return;
  event.preventDefault();
  event.stopPropagation();
  const shouldActivate = (isEnter && event.type === "keydown" && !event.repeat) ||
    (isSpace && event.type === "keyup");
  if (shouldActivate && typeof action === "function") action();
}

// React handlers and document listeners both receive composition keystrokes.
function isComposingKeyEvent(event) {
  const nativeEvent = event?.nativeEvent || event;
  return nativeEvent?.isComposing === true || nativeEvent?.keyCode === 229;
}

const DIALOG_FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function getDialogFocusableElements(dialogElement) {
  if (!dialogElement || typeof dialogElement.querySelectorAll !== "function") return [];
  return Array.from(dialogElement.querySelectorAll(DIALOG_FOCUSABLE_SELECTOR)).filter((element) => {
    if (!element || element.disabled === true || element.hidden === true || element.tabIndex < 0 ||
      element.getAttribute?.("aria-hidden") === "true" || String(element.getAttribute?.("type") || "").toLowerCase() === "hidden") return false;
    for (let ancestor = element.parentElement; ancestor && ancestor !== dialogElement; ancestor = ancestor.parentElement) {
      if (ancestor.hidden || ancestor.getAttribute?.("aria-hidden") === "true") return false;
      if (ancestor.tagName === "DETAILS" && !ancestor.open) {
        const summary = Array.from(ancestor.children).find((child) => child.tagName === "SUMMARY");
        if (!summary?.contains(element)) return false;
      }
    }
    return true;
  });
}

function keepFocusWithinDialog(event, dialogElement) {
  if (event?.key !== "Tab" || !dialogElement) return false;
  const focusableElements = getDialogFocusableElements(dialogElement);
  const activeElement = dialogElement.ownerDocument?.activeElement || null;
  const firstElement = focusableElements[0] || dialogElement;
  const lastElement = focusableElements[focusableElements.length - 1] || dialogElement;
  const activeIndex = focusableElements.indexOf(activeElement);
  let nextElement = null;

  if (focusableElements.length === 0 || !dialogElement.contains?.(activeElement) || activeIndex === -1) {
    nextElement = event.shiftKey ? lastElement : firstElement;
  } else if (event.shiftKey && activeElement === firstElement) {
    nextElement = lastElement;
  } else if (!event.shiftKey && activeElement === lastElement) {
    nextElement = firstElement;
  }

  if (!nextElement || typeof nextElement.focus !== "function") return false;
  event.preventDefault();
  nextElement.focus();
  return true;
}

function focusInitialDialogControl(dialogElement, preferredTarget = null) {
  if (!dialogElement) return false;
  const target = preferredTarget && typeof preferredTarget.focus === "function"
    ? preferredTarget
    : getDialogFocusableElements(dialogElement)[0] || dialogElement;
  if (!target || typeof target.focus !== "function") return false;
  target.focus();
  return true;
}

function restoreFocusAfterDialogClose(target, fallbackTarget = null) {
  const targetCanFocus = !!target && typeof target.focus === "function";
  const explicitFallbackCanFocus = !!fallbackTarget && typeof fallbackTarget.focus === "function";
  if (!targetCanFocus && !explicitFallbackCanFocus) return;
  const restore = () => {
    const closestFallback = targetCanFocus && typeof target.closest === "function"
      ? target.closest(".comment-card")
      : null;
    const fallback = explicitFallbackCanFocus ? fallbackTarget : closestFallback;
    const focusTarget = targetCanFocus && target.isConnected !== false && target.disabled !== true && !target.closest?.("[hidden]")
      ? target
      : fallback;
    if (!focusTarget || focusTarget.isConnected === false || typeof focusTarget.focus !== "function") return;
    // A delayed close receipt must not take focus from a newly opened dialog.
    const dialogs = focusTarget.ownerDocument?.querySelectorAll?.('[role="dialog"][aria-modal="true"]') || [];
    const activeDialog = dialogs[dialogs.length - 1];
    if (activeDialog && !activeDialog.contains(focusTarget)) return;
    focusTarget.focus();
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(restore);
  else setTimeout(restore, 0);
}

export { LINK_FOCUS_LONG_PRESS_MS, getLongPressDelay, prefersReducedMotion, scrollElementIntoView, hasSelectedTextWithin, suppressPressDefaults, releasePressCapture, isPointerOutsideTarget, handleQuickActionKeyboardEvent, isComposingKeyEvent, getDialogFocusableElements, keepFocusWithinDialog, focusInitialDialogControl, restoreFocusAfterDialogClose };
