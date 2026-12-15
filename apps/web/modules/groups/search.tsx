"use client"

import { useEffect, useRef } from "react"
import { useDebouncedCallback } from "@mantine/hooks"
import { ArrowRightIcon, SearchIcon } from "lucide-react"
import { parseAsInteger, parseAsString, useQueryStates } from "nuqs"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@workspace/ui/components/input-group"

export function GroupSearch({ shallow = true }: { shallow?: boolean }) {
  const [filters, setFilters] = useQueryStates(
    { q: parseAsString.withDefault(""), page: parseAsInteger.withDefault(1) },
    { history: "replace", shallow, scroll: false }
  )
  const input = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const lastSearch = useRef(filters.q)
  function search(value: string) {
    const q = value.trim().slice(0, 100)
    lastSearch.current = q
    void setFilters({ q, page: 1 })
  }
  const searchAfterTyping = useDebouncedCallback(search, 300)

  useEffect(() => {
    // Sync back/forward navigation without overwriting newer typing.
    if (filters.q === lastSearch.current) return
    searchAfterTyping.cancel()
    lastSearch.current = filters.q
    if (input.current) input.current.value = filters.q
  }, [filters.q, searchAfterTyping])

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (composing.current) return
        searchAfterTyping.cancel()
        search(input.current?.value ?? "")
      }}
    >
      <InputGroup className="h-11">
        <InputGroupInput
          ref={input}
          aria-label="Tên nhóm dịch"
          defaultValue={filters.q}
          maxLength={100}
          name="q"
          placeholder="Nhập tên nhóm..."
          onChange={(event) => {
            if (!composing.current) searchAfterTyping(event.target.value)
          }}
          onCompositionStart={() => {
            composing.current = true
            searchAfterTyping.cancel()
          }}
          onCompositionEnd={(event) => {
            composing.current = false
            searchAfterTyping(event.currentTarget.value)
          }}
        />
        <InputGroupAddon>
          <SearchIcon aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            aria-label="Tìm kiếm nhóm dịch"
            size="icon-sm"
            type="submit"
          >
            <ArrowRightIcon aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}
