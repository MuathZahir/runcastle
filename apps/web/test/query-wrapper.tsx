import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'

/**
 * A bare QueryClient for a component test whose tRPC is mocked whole: the
 * component reads the query cache itself (an optimistic write), so it needs a
 * client above it even when no query goes through it.
 */
export function QueryWrapper({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient())
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
