"use client";

import { Dropdown } from "./dropdown";

// Figma "Picker": 56 high, small label above the chosen value, chevron on the right. A styled list, not the
// browser's own menu (see Dropdown).
type PickerProps = {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  name?: string;
  className?: string;
};

export function Picker(props: PickerProps) {
  return <Dropdown {...props} />;
}
