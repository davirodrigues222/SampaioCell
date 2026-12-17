import { Suspense } from "react";
import { ProductSkeleton } from "@/components/skeletons";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, CreditCard, MapPin, Store, Truck } from "lucide-react";
import { ProductBuyBox } from "@/components/cart/product-buy-box";
import { StickyBuyBar } from "@/components/cart/sticky-buy-bar";
import { ModelPicker } from "@/components/model-picker";
import { ProductCard } from "@/components/product-card";
import { ProductVisual } from "@/components/product-visual";
import { getCategory } from "@/lib/catalog";
import { getProduct, getProducts, getRelatedProducts, PLACEHOLDER_SLUG } from "@/lib/catalog-server";
import { formatPrice } from "@/lib/format";

// produto cadastrado depois da publicação: a primeira visita espera a página pronta;
// sem isto ela usava a lista de produtos do build e mostrava "Página não encontrada"
export const ensureStatic = "navigation";

export async function generateStaticParams() {
  const products = await getProducts();
  // com a loja vazia, o build precisa de ao menos um endereço: a página dele dá 404
  const slugs = new Set(products.flatMap((p) => (p.group ? [p.group.slug, p.slug] : [p.slug])));
  return slugs.size ? [...slugs].map((slug) => ({ slug })) : [{ slug: PLACEHOLDER_SLUG }];
}

export async function generateMetadata(props: PageProps<"/produto/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const found = await getProduct(slug);
  if (!found) return {};
  return { title: found.product.name, description: found.product.description };
}

async function ProductContent({ params }: { params: PageProps<"/produto/[slug]">["params"] }) {
  const { slug } = await params;
  const found = await getProduct(slug);
  if (!found) notFound();
  const { product, siblings } = found;
  // produto com modelos, ainda sem escolher qual
  const choosing = !!product.models;

  const category = getCategory(product.category);
  const related = await getRelatedProducts(product);
  const lowStock = !choosing && product.stock > 0 && product.stock <= 3;

  return (
    <>
      <nav aria-label="Você está em" className="container-page pt-3 md:pt-6">
        <ol className="flex items-center gap-x-1 overflow-hidden text-xs whitespace-nowrap text-muted">
          {[
            { href: "/", label: "Início" },
            { href: "/loja", label: "Loja" },
            ...(category ? [{ href: `/loja/${category.slug}`, label: category.name }] : []),
          ].map((c) => (
            <li key={c.href} className="flex shrink-0 items-center gap-1">
              <Link href={c.href} className="inline-flex min-h-11 items-center px-0.5 hover:text-text active:text-text">
                {c.label}
              </Link>
              <ChevronRight className="size-3.5" aria-hidden />
            </li>
          ))}
          <li aria-current="page" className="min-w-0 truncate text-text">
            {product.name}
          </li>
        </ol>
      </nav>

      <div className="container-page grid gap-5 pb-10 md:gap-10 md:pt-4 lg:grid-cols-2 lg:gap-16">
        {/* no celular a foto ocupa a largura toda da tela */}
        <div className="-mx-4 md:mx-0">
          <ProductVisual
            name={product.name}
            image={product.image}
            icon={category?.icon ?? "phone"}
            size="large"
            className="rounded-none border-x-0 md:rounded-2xl md:border-x"
          />
        </div>

        <div className="flex flex-col gap-5 md:gap-6">
          <div>
            {category && (
              <Link
                href={`/loja/${category.slug}`}
                className="-my-2 inline-flex min-h-11 items-center text-sm font-medium text-accent-2 hover:underline"
              >
                {category.name}
              </Link>
            )}
            <h1 className="font-display text-2xl leading-tight font-extrabold tracking-tight italic md:text-4xl">
              {product.name}
            </h1>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-3">
              {product.priceVaries && <span className="text-sm text-muted">a partir de</span>}
              <p className="font-display text-4xl font-black tabular-nums">{formatPrice(product.price)}</p>
              {product.compareAtPrice && (
                <p className="text-lg text-muted tabular-nums line-through">{formatPrice(product.compareAtPrice)}</p>
              )}
            </div>
            <p className="mt-2 text-sm">
              {product.stock <= 0 ? (
                <span className="text-red-600 dark:text-red-300">Esgotado no momento</span>
              ) : lowStock ? (
                <span className="text-accent">{product.stock === 1 ? "Última unidade" : `Últimas ${product.stock} unidades`}</span>
              ) : (
                <span className="text-emerald-700 dark:text-emerald-300">Em estoque</span>
              )}
            </p>
          </div>

          <p className="leading-relaxed text-muted">{product.description}</p>

          {siblings && <ModelPicker icon={category?.icon ?? "phone"} models={siblings} selected={choosing ? undefined : product.id} />}

          {!choosing && (
            <div id="comprar">
              <ProductBuyBox key={product.id} product={product} />
            </div>
          )}

          <ul className="grid gap-3 rounded-2xl border border-line bg-card p-4 text-sm md:p-5">
            <li className="flex gap-3">
              <Store className="size-5 shrink-0 text-accent" aria-hidden />
              <span>
                <strong>Retire na loja</strong> ou mande um Uber Flash buscar —{" "}
                <span className="text-muted">Fortaleza e Região Metropolitana.</span>
              </span>
            </li>
            <li className="flex gap-3">
              <Truck className="size-5 shrink-0 text-accent" aria-hidden />
              <span>
                <strong>Envio para todo o Brasil</strong> <span className="text-muted">— em breve pelo site.</span>
              </span>
            </li>
            <li className="flex gap-3">
              <MapPin className="size-5 shrink-0 text-accent" aria-hidden />
              <span className="text-muted">Rua Itarema, 604A — Passaré, Fortaleza/CE</span>
            </li>
            <li className="flex gap-3">
              <CreditCard className="size-5 shrink-0 text-accent" aria-hidden />
              <span className="text-muted">Pix, cartão de crédito/débito ou dinheiro.</span>
            </li>
          </ul>
        </div>
      </div>

      {related.length > 0 && (
        <section className="container-page pt-4 md:pt-10">
          <h2 className="font-display text-2xl font-extrabold italic">Você também pode gostar</h2>
          <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-4 md:mt-6 lg:grid-cols-4">
            {related.map((p) => (
              <li key={p.id} className="flex">
                <ProductCard product={p} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {!choosing && <StickyBuyBar key={product.id} product={product} targetId="comprar" />}
    </>
  );
}

export default function ProductPage(props: PageProps<"/produto/[slug]">) {
  return (
    <Suspense fallback={<ProductSkeleton />}>
      <ProductContent params={props.params} />
    </Suspense>
  );
}
