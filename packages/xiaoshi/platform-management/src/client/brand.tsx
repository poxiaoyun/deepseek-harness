/** The served Rune logo, in the three shapes the shell lends a brand mark. */
import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import type { HeroBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { BRAND_NS } from './locales.ts'
import { runeLogoBridge, type RuneLogoState } from './styles.ts'

/** Props of {@link RuneLogo}. */
export interface RuneLogoProps {
  /** Rendered height in pixels. */
  readonly height: number
  /** Rendered width in pixels. */
  readonly width: number
  /** Use the compact icon instead of the full wordmark. */
  readonly compact?: boolean | undefined
  /** Extra class names of the wrapper. */
  readonly className?: string | undefined
  /** Accessible name of the image. */
  readonly alt: string
}

/** Props of {@link BrandMark} and {@link HeroBrandMark}. */
export interface BrandMarkProps {
  /** Accessible name of the image. */
  readonly alt: string
}

/** Props of {@link BrandMark}. */
export type SidebarBrandMarkProps = SidebarBrandMarkOwnerProps & BrandMarkProps

/** Props of {@link HeroBrandMark}. */
export type HeroBrandMarkProps = HeroBrandMarkOwnerProps & BrandMarkProps

/**
 * The logo the Desktop shell serves, following its current revision and
 * carrying the dark-mode wordmark overlay while the built-in logo stands.
 * @param props - geometry, compactness and accessible name.
 * @returns the logo element.
 */
export function RuneLogo({ height, width, compact, className, alt }: RuneLogoProps): JSX.Element {
  const [logo, setLogo] = useState<RuneLogoState | undefined>(undefined)
  useEffect(() => runeLogoBridge()?.subscribe(setLogo), [])
  const revision = logo?.revision ?? 0
  const src = `/rune-logo${compact === true ? '-icon' : ''}.png?v=${String(revision)}`
  const imgStyle = { display: 'block', objectFit: 'contain', width: '100%', height: '100%' } as const
  // A custom image has no known light and dark variant, so it sits on a
  // plate in dark mode instead of being inverted.
  const classes = [className, logo?.customized === true ? 'rune-logo-custom' : null].filter(Boolean).join(' ')
  return <span className={classes} style={{ position: 'relative', display: 'block', width, height, boxSizing: 'border-box' }}>
    <img src={src} width={width} height={height} alt={alt} decoding="async" style={imgStyle} />
    {compact === true || logo?.customized !== false
      ? null
      : <img src={src} width={width} height={height} alt="" className="rune-wordmark-in-dark" />}
  </span>
}

/**
 * The sidebar brand mark, compact in the collapsed rail.
 * @param props - requested edge, compactness and accessible name.
 * @returns the mark element.
 */
export function BrandMark({ size, compact, alt }: SidebarBrandMarkProps): JSX.Element {
  const height = typeof size === 'number' && size > 0 ? size : 24
  return <RuneLogo height={height} width={compact === true ? height : 88} compact={compact} alt={alt} />
}

/**
 * The wide brand mark shown before the blank-session headline.
 * @param props - requested edge and accessible name.
 * @returns the mark element.
 */
export function HeroBrandMark({ size, alt }: HeroBrandMarkProps): JSX.Element {
  const edge = typeof size === 'number' && size > 0 ? size : 48
  return <RuneLogo height={edge} width={edge * 2.6} alt={alt} />
}

/** Props of {@link SidebarBrandMarkEntry}. */
export type SidebarBrandMarkEntryProps = SidebarBrandMarkOwnerProps & PropsLocale<typeof BRAND_NS>

/**
 * Sidebar brand-mark slot entry: the mark with the accessible name the brand
 * namespace translates.
 * @param props - the shell's requested geometry and the locale seat.
 * @returns the mark element.
 */
export function SidebarBrandMarkEntry({ t, ...owner }: SidebarBrandMarkEntryProps): JSX.Element {
  return <BrandMark {...owner} alt={t('logoAlt')} />
}

/** Props of {@link HeroBrandMarkEntry}. */
export type HeroBrandMarkEntryProps = HeroBrandMarkOwnerProps & PropsLocale<typeof BRAND_NS>

/**
 * Blank-session brand-mark slot entry: the wide mark with the accessible name
 * the brand namespace translates.
 * @param props - the shell's requested geometry and the locale seat.
 * @returns the mark element.
 */
export function HeroBrandMarkEntry({ t, ...owner }: HeroBrandMarkEntryProps): JSX.Element {
  return <HeroBrandMark {...owner} alt={t('logoAlt')} />
}
