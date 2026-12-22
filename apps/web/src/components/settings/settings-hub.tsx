import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  ChevronRight,
  CreditCard,
  FolderOpen,
  LifeBuoy,
  LogOut,
  Mail,
  MessageCircleQuestion,
  Palette,
  Trash2,
  User,
  UserCog,
  type LucideIcon,
} from 'lucide-react'
import { auth } from '@/lib/firebase'
import { loginPathFor } from '@/lib/safe-return-path'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { SettingsHeader } from '@/components/settings/settings-header'
import { useScrollEdges } from '@/hooks/use-scroll-edges'

interface HubItem {
  href?: string
  action?: 'contact-support'
  title: string
  description: string
  icon: LucideIcon
}

interface HubGroup {
  label: string
  items: HubItem[]
}

const HUB_GROUPS: HubGroup[] = [
  {
    label: 'You',
    items: [
      {
        href: '/settings/profile',
        title: 'Profile',
        description: 'Your name, email addresses and phone numbers',
        icon: User,
      },
      {
        href: '/settings/appearance',
        title: 'Appearance',
        description: 'Choose light, dark or match your device',
        icon: Palette,
      },
    ],
  },
  {
    label: 'Receipts',
    items: [
      {
        href: '/settings/forwarding',
        title: 'Forwarding',
        description: 'The email address and number for sending expenses in',
        icon: Mail,
      },
      {
        href: '/settings/groups',
        title: 'Groups',
        description: 'Organize receipts by project, client or trip',
        icon: FolderOpen,
      },
      {
        href: '/settings/recently-deleted',
        title: 'Recently Deleted',
        description: 'Restore deleted expenses, or remove them for good',
        icon: Trash2,
      },
    ],
  },
  {
    label: 'Support',
    items: [
      {
        href: '/help',
        title: 'Help and Support',
        description: 'Guides for every part of Tab Up, plus the assistant',
        icon: LifeBuoy,
      },
      {
        action: 'contact-support',
        title: 'Contact Support',
        description: 'Chat with the assistant, or send a ticket to our team',
        icon: MessageCircleQuestion,
      },
    ],
  },
  {
    label: 'Account',
    items: [
      {
        href: '/settings/billing',
        title: 'Plan and Billing',
        description: 'Your plan, monthly usage and payment details',
        icon: CreditCard,
      },
      {
        href: '/settings/account',
        title: 'Account',
        description: 'Manage your account',
        icon: UserCog,
      },
    ],
  },
]

export function SettingsHub() {
  const navigate = useNavigate()
  const location = useLocation()
  const { assistant } = useAssistantContext()
  const [isCheckingAuth, setIsCheckingAuth] = useState(true)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const scrollEdges = useScrollEdges()
  const returnTo = `${location.pathname}${location.search}${location.hash}`

  const handleSignOut = async () => {
    setIsSigningOut(true)
    await auth.signOut()
    navigate('/auth/login')
  }

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (!user) {
        navigate(loginPathFor(returnTo), { replace: true })
      } else {
        setIsCheckingAuth(false)
      }
    })
    return () => unsubscribe()
  }, [navigate, returnTo])

  if (isCheckingAuth) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background">
        <Spinner className="size-8" />
      </main>
    )
  }

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-background">
      <SettingsHeader title="Settings" backHref="/" backLabel="Back" scrolled={scrollEdges.top} />
      <div ref={scrollEdges.ref} onScroll={scrollEdges.onScroll} className="flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-3xl space-y-6 px-4 pb-6 pt-4 md:pb-4">
          {HUB_GROUPS.map((group) => (
            <section
              key={group.label}
              aria-labelledby={`settings-group-${group.label}`}
              className="grid gap-1.5"
            >
              <h2
                id={`settings-group-${group.label}`}
                className="px-1 text-sm text-muted-foreground"
              >
                {group.label}
              </h2>
              <ul className="divide-y overflow-hidden rounded-lg border bg-card">
                {group.items.map((item) => {
                  const rowClassName =
                    'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50'
                  const content = (
                    <>
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                        <item.icon className="size-4" aria-hidden />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-sm font-medium text-foreground">{item.title}</span>
                        <span className="text-pretty text-xs text-muted-foreground">
                          {item.description}
                        </span>
                      </span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    </>
                  )
                  return (
                    <li key={item.title}>
                      {item.href ? (
                        <Link to={item.href} className={rowClassName}>
                          {content}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          className={rowClassName}
                          onClick={() => {
                            if (item.action === 'contact-support') assistant.openSupport()
                          }}
                        >
                          {content}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}

          <Button
            type="button"
            variant="outline"
            className="w-full rounded-full"
            onClick={handleSignOut}
            disabled={isSigningOut}
          >
            {isSigningOut ? <Spinner className="size-4" /> : <LogOut className="size-4" aria-hidden />}
            Sign out
          </Button>
        </div>
      </div>
    </main>
  )
}
