import * as React from 'react';
import {
  Select as UiSelect,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@/components/ui/select';
import type { TaxMode } from '@seikyu/shared';

type UiSelectProps = React.ComponentPropsWithoutRef<typeof UiSelect>;

type Props = Omit<UiSelectProps, 'value' | 'onValueChange'> & {
  value: TaxMode;
  onValueChange: (v: TaxMode) => void;
};

export function TaxModeSelect({ value, onValueChange, ...rest }: Props) {
  const handleChange = React.useCallback(
    (v: string) => {
      if (v === 'exclusive' || v === 'inclusive') {
        onValueChange(v);
      } else {
        // 予期しない値は無視（現状のRadix型はstring）
        // 将来的にRadixがジェネリック対応すれば削除可能
      }
    },
    [onValueChange]
  );

  return <UiSelect value={value} onValueChange={handleChange} {...rest} />;
}

export { SelectTrigger, SelectContent, SelectItem, SelectValue };
