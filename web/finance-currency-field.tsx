import { type ComponentProps, useRef } from "react";
import { TextInput } from "./ui/components";

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const digitCount = (text: string) => text.replace(/\D/g, "").length;

function caretAt(text: string, count: number) {
  let position = 0;
  while (count > 0 && position < text.length) {
    if (text[position++] !== ".") count--;
  }
  return position;
}

type Props = Pick<ComponentProps<typeof TextInput>, "id" | "disabled" | "required"> & {
  initialValue: string;
  onValue: (value: string) => void;
};

/** The input owns the draft display. Callers keep canonical amounts outside render state. */
export function CurrencyField({ initialValue, onValue, required = true, ...props }: Props) {
  const last = useRef(group(initialValue));
  const composing = useRef(false);

  function apply(input: HTMLInputElement, text: string, start: number, end = start) {
    const digits = text.replace(/\./g, "");
    if (!/^\d{0,18}$/.test(digits)) return false;
    const display = group(digits);
    if (input.value !== display) input.value = display;
    input.setSelectionRange(caretAt(display, start), caretAt(display, end));
    last.current = display;
    onValue(digits.replace(/^0+(?=\d)/, ""));
    return true;
  }

  function update(input: HTMLInputElement, inputType?: string) {
    const start = digitCount(input.value.slice(0, input.selectionStart ?? input.value.length));
    const end = digitCount(input.value.slice(0, input.selectionEnd ?? input.value.length));
    const digits = input.value.replace(/\./g, "");
    if (last.current.length === input.value.length + 1 && group(digits) === last.current) {
      // A virtual keyboard can delete the separator without sending a keydown.
      const index = start - (inputType === "deleteContentBackward" ? 1 : 0);
      if (
        index >= 0 &&
        (inputType === "deleteContentBackward" || inputType === "deleteContentForward")
      ) {
        apply(input, digits.slice(0, index) + digits.slice(index + 1), index);
        return;
      }
    }
    if (!apply(input, input.value, start, end)) {
      input.value = last.current;
      input.setSelectionRange(caretAt(input.value, start), caretAt(input.value, end));
    }
  }

  return (
    <TextInput
      {...props}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      required={required}
      pattern="[0-9.]*[1-9][0-9.]*"
      defaultValue={group(initialValue)}
      onChange={(event) => {
        if (!composing.current)
          update(event.currentTarget, (event.nativeEvent as InputEvent).inputType);
      }}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={(event) => {
        composing.current = false;
        update(event.currentTarget);
      }}
      onBeforeInput={(event) => {
        // React does not surface every deletion through beforeInput. The key
        // handler below handles physical keyboards, while input handles IME.
        if (composing.current) return;
        const data = (event.nativeEvent as InputEvent).data;
        if (data && !/^\d+$/.test(data)) event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (composing.current || event.altKey || event.ctrlKey || event.metaKey) return;
        const input = event.currentTarget;
        const { selectionStart: start, selectionEnd: end, value } = input;
        if (start === null || start !== end) return;
        const back = event.key === "Backspace" && value[start - 1] === ".";
        const forward = event.key === "Delete" && value[start] === ".";
        if (!back && !forward) return;
        event.preventDefault();
        const index = digitCount(value.slice(0, start)) - (back ? 1 : 0);
        const digits = value.replace(/\./g, "");
        apply(input, digits.slice(0, index) + digits.slice(index + 1), index);
      }}
      onPaste={(event) => {
        event.preventDefault();
        const pasted = event.clipboardData
          .getData("text/plain")
          .trim()
          .replace(/\s*(?:₫|VN[ĐD])$/iu, "");
        if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(pasted)) return;
        const input = event.currentTarget;
        const { selectionStart: start, selectionEnd: end, value } = input;
        const left = value.slice(0, start ?? value.length);
        const right = value.slice(end ?? value.length);
        apply(input, left + pasted + right, digitCount(left + pasted));
      }}
    />
  );
}
