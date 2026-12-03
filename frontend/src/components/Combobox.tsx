import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';

/** The value after it has stopped changing for `ms`; for type-ahead requests. */
export function useDebounced<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

type ComboboxProps<T> = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'onSelect'
> & {
  value: string;
  onChange: (text: string) => void;
  /** Suggestions for the current text; shown while the input has focus. */
  options: T[];
  optionKey: (option: T) => string;
  renderOption: (option: T) => ReactNode;
  onSelect: (option: T) => void;
  /** Suggestions are on their way: shows a "Searching…" row when there are none yet. */
  loading?: boolean;
  /** Shown when the text is long enough but nothing matches. */
  emptyText?: string;
  /** Text shorter than this shows no list. */
  minChars?: number;
};

/**
 * Text input with a suggestion list (WAI-ARIA combobox). Typing stays free;
 * arrow keys move through suggestions, Enter picks the highlighted one (or
 * submits the form when none is highlighted) and Escape closes the list.
 */
export function Combobox<T>({
  value,
  onChange,
  options,
  optionKey,
  renderOption,
  onSelect,
  loading = false,
  emptyText,
  minChars = 2,
  className = 'field__input',
  id: givenId,
  ...input
}: ComboboxProps<T>) {
  const autoId = useId();
  const id = givenId ?? autoId;
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);

  const long = value.trim().length >= minChars;
  const showEmpty = Boolean(emptyText) && !loading && options.length === 0;
  const expanded = open && long && (options.length > 0 || loading || showEmpty);

  // A new set of suggestions starts with nothing highlighted.
  // Compared by keys: callers may pass a new array on every render.
  const optionsKey = options.map(optionKey).join('\u0000');
  const [seen, setSeen] = useState(optionsKey);
  if (seen !== optionsKey) {
    setSeen(optionsKey);
    setActive(-1);
  }

  useEffect(() => {
    if (active < 0) return;
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function choose(option: T) {
    onSelect(option);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className="combobox">
      <input
        {...input}
        id={id}
        className={className}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={
          expanded && active >= 0 ? `${listId}-${active}` : undefined
        }
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={(e) => {
          setOpen(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setOpen(false);
          input.onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!options.length) return;
            e.preventDefault();
            setOpen(true);
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive((i) =>
              i < 0 && step < 0
                ? options.length - 1
                : (i + step + options.length) % options.length,
            );
          } else if (e.key === 'Enter' && expanded && active >= 0) {
            e.preventDefault();
            choose(options[active]);
          } else if (e.key === 'Escape' && expanded) {
            e.preventDefault();
            setOpen(false);
          }
          input.onKeyDown?.(e);
        }}
      />
      <ul
        ref={listRef}
        id={listId}
        role="listbox"
        className="combobox__list"
        hidden={!expanded}
      >
        {options.map((option, index) => (
          <li
            key={optionKey(option)}
            id={`${listId}-${index}`}
            data-index={index}
            role="option"
            aria-selected={index === active}
            className="combobox__option"
            // Keep focus in the input so the list does not close first.
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(index)}
            onClick={() => choose(option)}
          >
            {renderOption(option)}
          </li>
        ))}
        {options.length === 0 && loading && (
          <li className="combobox__note" role="presentation">
            Searching…
          </li>
        )}
        {showEmpty && (
          <li className="combobox__note" role="presentation">
            {emptyText}
          </li>
        )}
      </ul>
    </div>
  );
}
