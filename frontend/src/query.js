import { QueryClient } from '@tanstack/react-query'

export const client = new QueryClient({
  defaultOptions: { queries: { retry:false, networkMode:'always', gcTime:60000, refetchOnWindowFocus:false } },
})
