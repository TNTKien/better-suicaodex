import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"

export function VolumeSelect({
  items,
  value,
  onChange,
  id,
  label,
  placeholder,
  className,
}: {
  items: { value: string; label: string }[]
  value: string | null
  onChange: (value: string) => void
  id?: string
  label?: string
  placeholder?: string
  className?: string
}) {
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next)
      }}
    >
      <SelectTrigger id={id} aria-label={label} className={className}>
        <SelectValue
          className="min-w-0 overflow-hidden"
          placeholder={placeholder}
        />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              <span className="min-w-0 break-words whitespace-normal">
                {item.label}
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
