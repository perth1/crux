/**
 * Enter in a form field moves to the next field instead of submitting, so a stray Enter never saves
 * a half-filled form. From the last field it moves to the submit button, where Enter saves.
 * Ctrl/Cmd+Enter still submits from anywhere. Handlers that consumed Enter (a combobox picking an
 * option) call preventDefault and are left alone; textareas keep Enter for new lines.
 */
const FIELDS = [
  "input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset])",
  "select",
  "textarea",
  "button[role=combobox]",
  "button[type=submit]",
]
  .map((s) => `${s}:not([disabled])`)
  .join(",");

export function enterToNextField(e: React.KeyboardEvent<HTMLFormElement>) {
  if (e.key !== "Enter" || e.defaultPrevented || e.nativeEvent.isComposing) return;
  const target = e.target as HTMLElement;
  const form = e.currentTarget;
  if (e.metaKey || e.ctrlKey) {
    e.preventDefault();
    form.requestSubmit();
    return;
  }
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
  e.preventDefault();
  const fields = Array.from(form.querySelectorAll<HTMLElement>(FIELDS)).filter(
    (el) => el.tabIndex >= 0 && el.getClientRects().length > 0,
  );
  const next = fields[fields.indexOf(target) + 1];
  next?.focus();
  if (next instanceof HTMLInputElement) next.select();
}
