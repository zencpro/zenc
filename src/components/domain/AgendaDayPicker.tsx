export type AgendaDayPickerProps = {
  beyondWindowDates?: readonly string[];
  markedDates?: readonly string[];
  maxDate?: string;
  minDate?: string;
  onChange: (date: string) => void;
  selectedDate: string;
  testID?: string;
  today: string;
};

export function AgendaDayPicker(props: AgendaDayPickerProps) {
  void props;
  return null;
}
