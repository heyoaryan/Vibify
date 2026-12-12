import { memo } from 'react';
import { Disc3, ListMusic, Mic2 } from 'lucide-react';
import type { Collection } from '../saavn';
import { useNav } from '../nav';

/** Album / playlist / artist tile that opens the collection screen. */
export const CollectionCard = memo(function CollectionCard({ item }: { item: Collection }) {
  const { navigate } = useNav();
  const round = item.type === 'artist' ? 'rounded-full' : 'rounded-2xl';
  const Icon = item.type === 'artist' ? Mic2 : item.type === 'album' ? Disc3 : ListMusic;
  return (
    <button
      onClick={() => navigate({ name: 'collection', kind: item.type, id: item.id, title: item.name })}
      className="group w-32 shrink-0 text-left sm:w-40"
    >
      <div className={`relative aspect-square w-full overflow-hidden ${round} bg-ink-800 shadow-card`}>
        {item.imageUrl ? (
          <img
            src={item.imageUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="grid h-full w-full place-items-center text-ink-500"><Icon size={32} /></div>
        )}
      </div>
      <p className={`mt-2 line-clamp-2 text-sm font-semibold leading-snug text-ink-50 ${item.type === 'artist' ? 'text-center' : ''}`}>
        {item.name}
      </p>
      {item.type !== 'artist' && item.subtitle && (
        <p className="mt-0.5 line-clamp-1 text-xs text-ink-400">{item.subtitle}</p>
      )}
    </button>
  );
});

/** Titled horizontal scroller of collection cards. */
export const CollectionShelf = memo(function CollectionShelf({ title, items }: { title: string; items: Collection[] }) {
  if (!items.length) return null;
  return (
    <section>
      <h2 className="mb-3 font-display text-base font-bold text-ink-50 sm:text-lg">{title}</h2>
      <div className="-mx-3 flex gap-3 overflow-x-auto px-3 pb-2 no-scrollbar sm:-mx-5 sm:gap-4 sm:px-5 lg:-mx-8 lg:px-8">
        {items.map(item => <CollectionCard key={`${item.type}:${item.id}`} item={item} />)}
      </div>
    </section>
  );
});
