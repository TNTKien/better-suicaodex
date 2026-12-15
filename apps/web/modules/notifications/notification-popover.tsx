"use client"

import {
  BellIcon,
  BellOffIcon,
  CheckCheckIcon,
  DotIcon,
  RefreshCwIcon,
} from "lucide-react"
import Link from "next/link"
import { useInfiniteQuery } from "@tanstack/react-query"

import { useAccount } from "@/modules/account/provider"
import { systemNoticeOptions } from "@/modules/system-notices/api"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@workspace/ui/components/item"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import { Separator } from "@workspace/ui/components/separator"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Spinner } from "@workspace/ui/components/spinner"

import { useNotifications } from "@workspace/account/notifications"
import {
  notificationPresentation as sharedNotificationPresentation,
  notificationTime,
} from "@workspace/account/notifications-presentation"
import type { Notification } from "./api"

export function notificationPresentation(item: Notification) {
  return sharedNotificationPresentation(item)
}

function NotificationSkeleton() {
  return (
    <div aria-label="Đang tải thông báo" className="flex flex-col gap-3 p-4">
      {Array.from({ length: 3 }, (_, index) => (
        <div className="flex items-center gap-3" key={index}>
          <Skeleton className="size-8 shrink-0" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function NotificationPopover() {
  const { apiBaseUrl, status, user } = useAccount()
  const userId = status === "authenticated" ? (user?.id ?? null) : null
  const guest = status === "guest" || status === "error"
  const {
    open,
    setOpen,
    onOpenChange,
    notifications,
    read,
    readAll,
    unreadCount,
    badge,
  } = useNotifications<Notification>(apiBaseUrl, userId, guest)
  const notices = useInfiniteQuery({
    ...systemNoticeOptions(apiBaseUrl, 5),
    enabled: guest && open,
  })
  const feed = guest ? notices : notifications
  const items = guest
    ? notices.data?.pages[0]?.data.map((notice) => ({
        id: notice.id,
        title: notice.title,
        href: sharedNotificationPresentation({ type: "system_notice", notice })
          .href,
        createdAt: notice.createdAt,
        description: null,
        unread: false,
      }))
    : notifications.data?.data.map((item) => ({
        ...notificationPresentation(item),
        id: item.id,
        createdAt: item.createdAt,
        unread: !item.readAt,
      }))

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            aria-label={
              unreadCount > 0
                ? `Thông báo, ${unreadCount} chưa đọc`
                : "Thông báo"
            }
            className="relative shrink-0"
            disabled={status === "loading"}
            size="icon-sm"
            title="Thông báo"
            variant="outline"
          />
        }
      >
        <BellIcon aria-hidden="true" />
        {unreadCount > 0 ? (
          <Badge
            aria-label={`${unreadCount} thông báo chưa đọc`}
            className="absolute -top-2 -right-2 min-w-5 px-1"
          >
            {badge}
          </Badge>
        ) : null}
      </PopoverTrigger>

      <PopoverContent
        align="end"
        className="w-[min(24rem,calc(100vw-2rem))] gap-0 p-0"
        positionMethod="fixed"
        sideOffset={8}
      >
        <PopoverHeader className="flex-row items-center justify-between gap-3 px-4 py-3">
          <PopoverTitle>
            {guest ? "Thông báo hệ thống" : "Thông báo"}
          </PopoverTitle>
          {userId && (
            <Button
              disabled={unreadCount === 0 || readAll.isPending}
              onClick={() => readAll.mutate()}
              size="sm"
              type="button"
              variant="ghost"
            >
              {readAll.isPending ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <CheckCheckIcon data-icon="inline-start" />
              )}
              Đã đọc
            </Button>
          )}
        </PopoverHeader>
        <Separator />

        {feed.isPending ? (
          <NotificationSkeleton />
        ) : feed.isError ? (
          <Empty className="min-h-48 p-6">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BellOffIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>Không thể tải thông báo</EmptyTitle>
              <EmptyDescription>Vui lòng thử lại sau ít phút.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={() => void feed.refetch()} size="sm">
                <RefreshCwIcon data-icon="inline-start" />
                Thử lại
              </Button>
            </EmptyContent>
          </Empty>
        ) : !items?.length ? (
          <Empty className="min-h-48 p-6">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BellIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>Chưa có thông báo</EmptyTitle>
              <EmptyDescription>
                Thông báo mới sẽ xuất hiện tại đây.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ItemGroup className="max-h-[min(28rem,65vh)] gap-0 overflow-y-auto p-2">
            {items.map((item) => (
              <Item
                className={item.unread ? "bg-primary/10" : undefined}
                key={item.id}
                onClick={() => {
                  setOpen(false)
                  if (userId && item.unread) read.mutate(item.id)
                }}
                render={<Link href={item.href} prefetch={false} />}
                size="sm"
                variant={item.unread ? "muted" : "default"}
              >
                {userId && (
                  <ItemMedia variant="icon">
                    {item.unread ? (
                      <DotIcon className="text-primary" strokeWidth={10} />
                    ) : (
                      <CheckCheckIcon />
                    )}
                  </ItemMedia>
                )}
                <ItemContent className="min-w-0">
                  <ItemTitle className="line-clamp-1 w-full">
                    {item.title}
                  </ItemTitle>
                  {item.description && (
                    <ItemDescription className="line-clamp-1">
                      {item.description}
                    </ItemDescription>
                  )}
                </ItemContent>
                <ItemFooter className="justify-end">
                  <time dateTime={item.createdAt} className="truncate text-xs">
                    {notificationTime(item.createdAt)}
                  </time>
                </ItemFooter>
              </Item>
            ))}
          </ItemGroup>
        )}
        {guest && (
          <Link
            href="/system-notice"
            prefetch={false}
            onClick={() => setOpen(false)}
            className="border-t p-3 text-center text-sm font-medium hover:underline"
          >
            Xem tất cả
          </Link>
        )}
      </PopoverContent>
    </Popover>
  )
}
