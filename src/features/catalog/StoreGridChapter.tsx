import { useEffect, useMemo, useRef, useState } from 'react'
import type { CatalogProduct } from '../../../shared/api/contracts'
import { Container } from '../../components/ui/Container'
import { collectionFullName, collectionLabel, collectionTitle } from '../../content/collections'
import { modelPhotos } from '../../content/model-photos'
import { modelStories } from '../../content/model-stories'
import { ModelFrame } from './ModelFrame'

/**
 * Capítulo 5 · Colección Woodland Signature / The Master Series. El catálogo real en cuadrícula de tienda (estilo de la
 * referencia que envió Brigitte, teakhaus.com): foto, colección y nombre (sin precios ni botón de pedido, pedido del
 * equipo 2026-11-10). Tocar la tarjeta abre la ficha del modelo (apodo, descripción, medidas y precios), y desde ella
 * «Pedir esta tabla» abre en el chat su tarjeta de pedido, con todas sus medidas para elegir. Conserva `catalog-pan-title` porque Teca lleva al cliente
 * hasta esta sección con ese selector.
 */
export function StoreGridChapter({ products }: { products: CatalogProduct[] }) {
  // Una colección a la vez (Parrilla y Cocina, Piqueo y Servir); empieza en la primera.
  const collections = useMemo(() => [...new Map(products.flatMap((p) => (p.category ? [[p.category.slug, p.category.name] as const] : []))).entries()], [products])
  const [chosen, setChosen] = useState('')
  const active = collections.some(([slug]) => slug === chosen) ? chosen : (collections[0]?.[0] ?? '')
  const shown = active ? products.filter((p) => p.category?.slug === active) : products
  const activeName = collections.find(([slug]) => slug === active)?.[1] ?? ''
  const activeTitle = active ? collectionTitle(active, activeName) : 'Colección Woodland Signature / The Master Series'

  // Las tarjetas entran cuando la cuadrícula llega a la pantalla, y otra vez al cambiar de colección.
  const gridRef = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  // Ficha del modelo abierta (al tocar su foto), o null.
  const [framed, setFramed] = useState<CatalogProduct | null>(null)
  useEffect(() => {
    const grid = gridRef.current
    if (!grid || seen) return
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setSeen(true), { rootMargin: '0px 0px -15% 0px' })
    observer.observe(grid)
    return () => observer.disconnect()
  }, [seen])

  return (
    <section className="bg-marfil py-16 text-carbon sm:py-24" aria-labelledby="catalog-pan-title">
      <Container>
        {/* El título cambia con la colección elegida. En una sola línea (más chica) en pantallas anchas; en el celular se acomoda sola. */}
        <h2 id="catalog-pan-title" className="title-script text-center text-3xl sm:text-4xl lg:whitespace-nowrap">
          {activeTitle}
        </h2>
        <ul className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-semibold tracking-[0.28em] text-carbon-600 uppercase sm:text-[13px]">
          {['Piezas con origen peruano', 'Artesanía de autor', 'Origen auténtico'].map((phrase, i) => (
            <li key={phrase} className="flex items-center gap-3">
              {i > 0 && <span aria-hidden="true" className="size-1 rounded-full bg-madera" />}
              {phrase}
            </li>
          ))}
        </ul>
        {collections.length > 1 && (
          <div role="group" aria-label="Colección" className="-mx-5 mt-8 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0">
            {collections.map(([slug, name]) => (
              <button
                key={slug}
                type="button"
                aria-pressed={slug === active}
                onClick={() => setChosen(slug)}
                className={`min-h-11 shrink-0 rounded-md border px-5 text-xs font-semibold tracking-[0.16em] whitespace-nowrap uppercase transition-colors ${slug === active ? 'border-carbon bg-carbon text-marfil' : 'border-carbon/30 text-carbon hover:border-carbon'}`}
              >
                {collectionLabel(slug, name)}
              </button>
            ))}
          </div>
        )}
        <div ref={gridRef}>
        <ul key={seen ? active : 'waiting'} className={`mt-12 grid grid-cols-1 gap-x-6 gap-y-14 sm:grid-cols-2 lg:grid-cols-3 ${seen ? '' : 'opacity-0'}`}>
          {shown.map((product, i) => {
            const photo = modelPhotos[product.slug]
            return (
              <li key={product.id} className="group relative animate-card-in" style={{ animationDelay: `${i * 110}ms` }}>
                <button type="button" aria-label={`Ver la ficha de ${product.name}`} onClick={() => setFramed(product)} className="block w-full cursor-zoom-in">
                  <div className="aspect-square animate-photo-in overflow-hidden rounded-lg bg-beige/50" style={{ animationDelay: `${i * 110 + 80}ms` }}>
                    {photo ? (
                      <div className="relative h-full w-full animate-unzoom" style={{ animationDelay: `${i * 110 + 80}ms` }}>
                        <img src={photo.src} alt={photo.alt} loading="lazy" style={{ objectPosition: photo.focus }} className="h-full w-full object-cover transition-transform duration-700 ease-suave group-hover:scale-105" />
                        {/* Al pasar el cursor (o enfocar con teclado) la foto con comida se funde con la tabla sola. */}
                        {photo.bare && (
                          <img
                            src={photo.bare.src}
                            alt=""
                            loading="lazy"
                            style={{ objectPosition: photo.bare.focus }}
                            className="absolute inset-0 h-full w-full object-cover opacity-0 transition-[opacity,transform] duration-500 ease-suave group-hover:scale-105 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100"
                          />
                        )}
                      </div>
                    ) : (
                      <div className="grid h-full place-items-center text-sm text-carbon-600">Fotografía pendiente</div>
                    )}
                  </div>
                  {product.category && <p className="mt-4 text-left text-xs tracking-[0.18em] text-carbon-600 uppercase sm:text-[13px]">{collectionFullName(product.category.slug, product.category.name)}</p>}
                  {/* Nombre en letra normal y, debajo y más chico, el apodo en cursiva (como en la ficha). */}
                  <h3 className="mt-1 text-left font-sans text-2xl font-light tracking-[0.1em] text-carbon/90">{product.name}</h3>
                  {modelStories[product.slug] && <p className="title-script text-left text-xl text-carbon-600/90">{modelStories[product.slug]!.nickname}</p>}
                </button>
              </li>
            )
          })}
        </ul>
        </div>
      </Container>
      {framed && <ModelFrame key={framed.id} product={framed} onClose={() => setFramed(null)} />}
    </section>
  )
}
