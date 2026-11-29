# Performance checklist

For web front ends, mobile apps and services. Build these in from the start; when fixing an existing slow app, follow the "Fixing a slow app" procedure at the end.

## Budgets (web)

Measured with Lighthouse in mobile mode on the production build:

| Metric | Budget |
| --- | --- |
| Performance score | 90 or more |
| Largest Contentful Paint | under 2.5 s |
| Interaction to Next Paint | under 200 ms |
| Cumulative Layout Shift | under 0.1 |
| JavaScript sent on first load | under 200 KB compressed per route |

CI runs Lighthouse CI on the main pages and fails a pull request that breaks a budget.

## Images, fonts and loading

- [ ] Images through `next/image` (or Expo Image on mobile): WebP or AVIF, explicit width and height, lazy-loaded below the fold, `priority` only on the main above-the-fold image.
- [ ] Fonts self-hosted with `next/font` (no request to a third-party font server at runtime), preloaded, `font-display: swap`, at most two families.
- [ ] Route-level code splitting (Next.js does this per route); heavy components (charts, 3D, editors, animation scenes) loaded with `next/dynamic` and only where they are shown.
- [ ] Non-critical third-party scripts deferred (`next/script` with `strategy="lazyOnload"`).

## Network and caching

- [ ] Static assets served from a CDN with long cache lifetimes and hashed file names (default on Vercel, Netlify and Cloudflare Pages).
- [ ] Brotli or gzip compression on for all text responses (on by default on those hosts; enable it in `@fastify/compress` for services).
- [ ] API responses that are the same for everyone (asset lists, products, grant pages) cached with `Cache-Control` and revalidated; per-user responses never cached publicly.
- [ ] Expensive reads (aggregations, chain-derived summaries) cached in the service or materialized by the indexer, not recomputed per request.
- [ ] Chain reads batched where the RPC allows it; never one RPC call per list item.

## Database

- [ ] An index on every column used to filter, join or sort (`WHERE`, `JOIN`, `ORDER BY`); checked with `EXPLAIN ANALYZE` on realistic data.
- [ ] No N+1 queries: load related rows in one query or a batched loader.
- [ ] Every list endpoint is paginated (cursor-based for event and transaction feeds) with a maximum page size.

## Front end

- [ ] Big lists paginated or virtualized.
- [ ] No unnecessary re-renders: stable keys, memoized expensive children, state kept as low in the tree as possible. Check with React DevTools Profiler on the slowest screen.
- [ ] Unused packages removed (`npx depcheck`); bundle analysed (`@next/bundle-analyzer`) after adding any UI or chart library.
- [ ] Loading skeletons for every view that waits on data, sized like the final content so nothing jumps.
- [ ] Next likely page prefetched (`next/link` does this in view; use `router.prefetch` for flows such as "review then confirm").
- [ ] Animations respect `prefers-reduced-motion` and do not block the main thread on load.

## Mobile (Expo)

- [ ] App starts to a usable screen in under 3 s on a 2 GB RAM Android phone.
- [ ] Lists use `FlatList` or `FlashList`, never `ScrollView` with many children.
- [ ] Works offline where the project file asks for it: queue actions and reconcile when back online.

## Fixing a slow app

Work in a branch (`git checkout -b perf/<area>`), one step at a time, and run the tests after every step so nothing breaks. Record each change and its effect in the pull request.

1. **Measure:** run Lighthouse (and the profiler or `EXPLAIN ANALYZE` for services) and record the starting numbers.
2. **Images, fonts, loading:** compress and convert images, lazy-load below the fold, split code by route, self-host and preload fonts.
3. **Network:** CDN for static files, Brotli on.
4. **Caching:** cache API responses and expensive queries.
5. **Database:** add the missing indexes, fix N+1 queries.
6. **Front end:** paginate big lists, stop unnecessary re-renders, remove unused packages, defer non-critical scripts, add skeletons, prefetch the next page.
7. **Verify:** run Lighthouse again and put the before and after numbers in the pull request.
