import * as React from 'react';
import {
  Select as UiSelect,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@/components/ui/select';

export type EnumOption<V extends string> = { value: V; label: React.ReactNode };

type UiProps = React.ComponentPropsWithoutRef<typeof UiSelect>;

type Props<V extends string> = Omit<UiProps, 'value' | 'onValueChange'> & {
  value: V;
  options: EnumOption<V>[];
  placeholder?: React.ReactNode;
  onValueChange: (v: V) => void;
  triggerProps?: React.ComponentPropsWithoutRef<typeof SelectTrigger>;
};

export function EnumSelect<V extends string>({
  value,
  options,
  onValueChange,
  placeholder = '選択',
  triggerProps,
  ...rest
}: Props<V>) {
  const handle = React.useCallback(
    (raw: string) => {
      const found = options.find((o) => o.value === raw);
      if (found) onValueChange(found.value);
    },
    [onValueChange, options]
  );

  return (
    <UiSelect value={value} onValueChange={handle} {...rest}>
      <SelectTrigger {...triggerProps}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </UiSelect>
  );
}
