import type { SerializableProviderRef } from "@/utils/providers/provider-ref"

/**
 * Which provider a request runs on. There is only one kind now — the user's own
 * — so this is the ref itself; the name stays because it marks the place where
 * a request's routing is decided.
 */
export interface ProviderRequestRouting<
  Ref extends SerializableProviderRef = SerializableProviderRef,
> {
  providerRef: Ref
}
