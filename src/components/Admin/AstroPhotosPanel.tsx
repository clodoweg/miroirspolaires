/**
 * Liste des astrophotos de l'admin : lecture du catalogue (CSV AstroBin) et de sa complétude.
 *
 * Responsabilité : filtrer par ce qui manque, afficher un tableau sans défilement horizontal et, au clic sur une
 * ligne, un tiroir avec la liste de contrôle de la photo et ses actions (éditer la fiche, retraiter la photo,
 * ouvrir AstroBin). Le CSV n'est jamais édité ici (voir `.claude/rules/admin-api.md`).
 */
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { BookOpen, Database, FileText, Globe, RefreshCw, X } from 'lucide-react';
import AdminProviders from './AdminProviders';
import AstroAnnotationCell from './AstroAnnotationCell';
import AstroRefreshButton from './AstroRefreshButton';
import ClaudeCodeNotice from './ClaudeCodeNotice';
import PageHeader from './PageHeader';
import { useToast } from './Toast';
import { WEB_IMAGES_CHANGED_EVENT } from './WebImagesReminder';
import AdminButton, { adminButtonClasses } from './ui/AdminButton';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import Drawer from './ui/Drawer';
import EffectHint from './ui/EffectHint';
import FilterTabs from './ui/FilterTabs';
import ListThumbnail from './ui/ListThumbnail';
import StatusBadge from './ui/StatusBadge';
import {
    ANNOTATION_FILTERS,
    matchesAnnotationFilter,
    type AnnotationAttempt,
    type AnnotationFilter,
    type AnnotationInfo,
} from '@/lib/admin/annotation-source';
import {
    ASTRO_LIST_FILTERS,
    getAstroChecks,
    getMissingAstroChecks,
    matchesAstroListFilter,
    parseAstroListFilter,
    type AstroListFilter,
} from '@/lib/admin/astro-completeness';
import { formatDate, formatInteger } from '@/lib/admin/formats';
import { normalizeForSearch } from '@/lib/admin/command-palette';

interface CsvPhoto {
    ID: string;
    Title: string;
    Uploaded: string;
    Type: string;
    Constellation: string;
    Url: string;
    year: string;
    hasRaw: boolean;
    hasMini: boolean;
    hasAlt: boolean;
    hasWiki: boolean;
    hasDetails: boolean;
    hasSeo: boolean;
    hasAnnotation: boolean;
    altText?: string;
    wikiDesc?: string;
    wikiSource?: string;
    techDetails?: {
        discovery: string | null;
        object_type: string | null;
        dimensions_ly: number | null;
        distance_ly: number | null;
        apparent_dimensions: string | null;
        apparent_magnitude: number | null;
        apparent_radius: number | null;
        source_url: string | null;
    };
    seoDesc?: string;
    rawPath?: string;
    miniPath?: string;
    annotationPath?: string;
    annotation?: AnnotationInfo;
    annotationRun?: AnnotationAttempt;
    annotationRunCount?: number;
    draft?: boolean;
    thumbnailUrls?: string[];
}

export default function AstroPhotosPanel({ remote = false }: { remote?: boolean }) {
    return (
        <AdminProviders>
            <AstroPhotosPanelInner remote={remote} />
        </AdminProviders>
    );
}

type AnnotationOriginFilter = 'all' | AnnotationFilter;

function AstroPhotosPanelInner({ remote }: { remote: boolean }) {
    const toast = useToast();
    const [photos, setPhotos] = useState<CsvPhoto[]>([]);
    const [loading, setLoading] = useState(false);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [editedPhoto, setEditedPhoto] = useState<CsvPhoto | null>(null);
    const [search, setSearch] = useState('');
    // POURQUOI : la liste « À faire » du tableau de bord ouvre la vue déjà filtrée (`?filtre=missing-wiki`).
    const [filter, setFilter] = useState<AstroListFilter>(() =>
        typeof window === 'undefined'
            ? 'all'
            : parseAstroListFilter(new URLSearchParams(window.location.search).get('filtre')),
    );
    const [annotationOrigin, setAnnotationOrigin] = useState<AnnotationOriginFilter>('all');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/admin/astrophotos/recent?limit=all');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            setPhotos((await res.json()) as CsvPhoto[]);
        } catch (e) {
            toast.error(String((e as Error).message ?? e), { title: 'Erreur de chargement' });
        } finally {
            setLoading(false);
        }
    }, [toast]);

    useEffect(() => {
        void load();
        // POURQUOI : l'import (page « Importer ») signale ses fins d'exécution par cet événement.
        const reload = () => void load();
        window.addEventListener(WEB_IMAGES_CHANGED_EVENT, reload);
        return () => window.removeEventListener(WEB_IMAGES_CHANGED_EVENT, reload);
    }, [load]);

    const searched = useMemo(() => {
        const query = normalizeForSearch(search.trim());
        return photos.filter((photo) => {
            if (annotationOrigin !== 'all' && !matchesAnnotationFilter(photo, annotationOrigin)) return false;
            if (!query) return true;
            return [photo.ID, photo.Title, photo.Type, photo.Constellation].some((field) =>
                normalizeForSearch(field ?? '').includes(query),
            );
        });
    }, [photos, search, annotationOrigin]);
    const visible = searched.filter((photo) => matchesAstroListFilter(photo, filter));
    const missingSeo = photos.filter((photo) => !photo.hasSeo).length;
    const selected = photos.find((photo) => photo.ID === selectedId) ?? null;

    const tabs = ASTRO_LIST_FILTERS.map(({ id, label }) => ({
        value: id,
        label,
        count: searched.filter((photo) => matchesAstroListFilter(photo, id)).length,
    }));

    const columns: DataTableColumn<CsvPhoto>[] = [
        {
            id: 'title',
            header: 'Photo',
            sortValue: (photo) => photo.Title,
            cell: (photo) => (
                <div className="flex min-w-0 items-center gap-3">
                    <ListThumbnail urls={photo.thumbnailUrls} />
                    <div className="flex min-w-0 flex-col">
                        <span className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-medium text-mp-text-heading">{photo.Title}</span>
                            {photo.draft && <StatusBadge tone="muted">brouillon</StatusBadge>}
                        </span>
                        <span className="font-mono text-xs text-mp-text-muted">{photo.ID}</span>
                    </div>
                </div>
            ),
            className: 'max-w-0 w-1/3',
        },
        {
            id: 'type',
            header: 'Type',
            sortValue: (photo) => photo.Type,
            cell: (photo) => <span className="line-clamp-2 text-mp-text-body">{photo.Type || '–'}</span>,
            className: 'hidden md:table-cell',
        },
        {
            id: 'constellation',
            header: 'Constellation',
            sortValue: (photo) => photo.Constellation,
            cell: (photo) => <span className="text-mp-text-body">{photo.Constellation || '–'}</span>,
            className: 'hidden lg:table-cell',
        },
        {
            id: 'uploaded',
            header: 'Envoyée',
            sortValue: (photo) => photo.Uploaded,
            cell: (photo) => (
                <time dateTime={photo.Uploaded} className="whitespace-nowrap text-mp-text-muted">
                    {formatDate(photo.Uploaded) || photo.Uploaded.slice(0, 10)}
                </time>
            ),
        },
        {
            id: 'completeness',
            header: 'Complétude',
            sortValue: (photo) => getMissingAstroChecks(photo).length,
            cell: (photo) => {
                const missing = getMissingAstroChecks(photo);
                return missing.length === 0 ? (
                    <StatusBadge tone="success">complète</StatusBadge>
                ) : (
                    <span title={missing.map((check) => check.label).join(', ')}>
                        <StatusBadge tone="warning">
                            {missing.length === 1 ? missing[0].label : `${missing.length} manques`}
                        </StatusBadge>
                    </span>
                );
            },
        },
    ];

    return (
        <div className="flex flex-col gap-5">
            <PageHeader
                page="astrophotos"
                meta={<span className="font-mono">{formatInteger(photos.length)} photos</span>}
                actions={
                    <>
                        <AdminButton variant="ghost" onClick={() => void load()} disabled={loading}>
                            {loading ? 'Lecture…' : 'Actualiser'}
                        </AdminButton>
                        <a href="/admin/astrophotos/importer" className={adminButtonClasses('primary')}>
                            Importer depuis AstroBin
                        </a>
                    </>
                }
            />

            {!loading && missingSeo > 0 && (
                <ClaudeCodeNotice
                    message={`${missingSeo} photo(s) sans description SEO`}
                    commands={['/generate-seo astro']}
                />
            )}

            <div className="flex flex-col gap-3 md:flex-row md:items-end">
                <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-mp-text-muted">
                    Rechercher
                    <input
                        type="search"
                        placeholder="Titre, ID, type, constellation"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        className="admin-input min-h-touch lg:min-h-9"
                    />
                </label>
                <label className="flex flex-col gap-1 text-xs text-mp-text-muted">
                    Origine du calque
                    <select
                        value={annotationOrigin}
                        onChange={(event) => setAnnotationOrigin(event.target.value as AnnotationOriginFilter)}
                        className="admin-input min-h-touch lg:min-h-9"
                    >
                        <option value="all">Toutes</option>
                        {(Object.keys(ANNOTATION_FILTERS) as AnnotationFilter[]).map((key) => (
                            <option key={key} value={key}>
                                {ANNOTATION_FILTERS[key]}
                            </option>
                        ))}
                    </select>
                </label>
            </div>

            <FilterTabs value={filter} onChange={setFilter} tabs={tabs} label="Filtrer les astrophotos" />

            <DataTable
                caption="Astrophotos du catalogue AstroBin"
                columns={columns}
                rows={visible}
                getRowId={(photo) => photo.ID}
                onRowSelect={(photo) => setSelectedId(photo.ID)}
                selectedId={selectedId}
                rowLabel={(photo) => `Ouvrir ${photo.Title}`}
                empty={loading ? 'Lecture du catalogue…' : 'Aucune photo ne correspond.'}
            />

            <Drawer
                open={selected !== null}
                onClose={() => setSelectedId(null)}
                title={selected?.Title ?? ''}
                subtitle={selected ? `${selected.ID} · ${selected.Type || 'type inconnu'}` : undefined}
                size="lg"
                footer={selected ? renderPhotoActions(selected, remote, () => setEditedPhoto(selected)) : undefined}
            >
                {selected && <PhotoDetails photo={selected} />}
            </Drawer>

            {editedPhoto && (
                <MetadataEditorModal photo={editedPhoto} onClose={() => setEditedPhoto(null)} onSave={load} />
            )}
        </div>
    );
}

// POURQUOI une fonction de rendu et non un composant : elle est rappelée à chaque rendu du panneau sans
// démonter les boutons (dont l'état « lancement en cours » du retraitement).
function renderPhotoActions(photo: CsvPhoto, remote: boolean, onEdit: () => void) {
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
                <AdminButton variant="primary" onClick={onEdit}>
                    Éditer la fiche
                </AdminButton>
                <AstroRefreshButton photoId={photo.ID} title={photo.Title} remote={remote} />
                {photo.Url && (
                    <a href={photo.Url} className={adminButtonClasses('ghost')}>
                        AstroBin<span aria-hidden="true">&nbsp;↗</span>
                    </a>
                )}
            </div>
            <EffectHint
                effects={
                    remote
                        ? [
                              'Retraiter : job GitHub Actions',
                              'médias, calque, miniature, versions web',
                              'commit sur dev',
                          ]
                        : ['Retraiter : ouvre l’importeur pré-rempli']
                }
            />
        </div>
    );
}

function PhotoDetails({ photo }: { photo: CsvPhoto }) {
    return (
        <div className="flex flex-col gap-6">
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-mp-text-muted">Constellation</dt>
                <dd className="text-mp-text-heading">{photo.Constellation || '–'}</dd>
                <dt className="text-mp-text-muted">Envoyée sur AstroBin</dt>
                <dd className="text-mp-text-heading">{formatDate(photo.Uploaded) || photo.Uploaded}</dd>
                <dt className="text-mp-text-muted">Dossier</dt>
                <dd className="font-mono text-mp-text-heading">{photo.year || '–'}</dd>
                <dt className="text-mp-text-muted">Calque</dt>
                <dd>
                    <AstroAnnotationCell
                        hasAnnotation={photo.hasAnnotation}
                        annotation={photo.annotation}
                        annotationRun={photo.annotationRun}
                        annotationRunCount={photo.annotationRunCount}
                        annotationPath={photo.annotationPath}
                    />
                </dd>
            </dl>

            <section aria-labelledby={`checks-${photo.ID}`} className="flex flex-col gap-2">
                <h3 id={`checks-${photo.ID}`} className="font-sans text-sm font-semibold text-mp-text-heading">
                    Liste de contrôle
                </h3>
                <ul className="flex flex-col divide-y divide-mp-border-light">
                    {getAstroChecks(photo).map((check) => (
                        <li key={check.id} className="flex items-start gap-3 py-2">
                            <span className="w-20 shrink-0">
                                <StatusBadge tone={check.ok ? 'success' : 'warning'}>
                                    {check.ok ? 'ok' : 'manque'}
                                </StatusBadge>
                            </span>
                            <div className="flex min-w-0 flex-col">
                                <span className="text-sm text-mp-text-heading">{check.label}</span>
                                {!check.ok && <span className="text-xs text-mp-text-muted">{check.fix}</span>}
                            </div>
                        </li>
                    ))}
                </ul>
            </section>

            {(photo.altText || photo.seoDesc || photo.wikiDesc) && (
                <section aria-labelledby={`texts-${photo.ID}`} className="flex flex-col gap-3">
                    <h3 id={`texts-${photo.ID}`} className="font-sans text-sm font-semibold text-mp-text-heading">
                        Textes
                    </h3>
                    {photo.altText && <TextExcerpt label="Alt" text={photo.altText} />}
                    {photo.seoDesc && <TextExcerpt label="Description SEO" text={photo.seoDesc} />}
                    {photo.wikiDesc && <TextExcerpt label="Wikipedia" text={photo.wikiDesc} />}
                </section>
            )}
        </div>
    );
}

function TextExcerpt({ label, text }: { label: string; text: string }) {
    return (
        <div className="flex flex-col gap-0.5">
            <span className="text-xs text-mp-text-muted">{label}</span>
            <p className="line-clamp-4 text-sm text-mp-text-body">{text}</p>
        </div>
    );
}

interface MetadataEditorModalProps {
    photo: CsvPhoto;
    onClose: () => void;
    onSave: () => void;
}

function MetadataEditorModal({ photo, onClose, onSave }: MetadataEditorModalProps) {
    const toast = useToast();
    const [activeTab, setActiveTab] = useState<'alt' | 'wiki' | 'tech' | 'seo'>('alt');
    const [saving, setSaving] = useState(false);
    const fieldId = useId();

    // Form states
    const [altText, setAltText] = useState(photo.altText || '');

    const [wikiDesc, setWikiDesc] = useState(photo.wikiDesc || '');
    const [wikiSource, setWikiSource] = useState(photo.wikiSource || '');

    const [discovery, setDiscovery] = useState(photo.techDetails?.discovery || '');
    const [objectType, setObjectType] = useState(photo.techDetails?.object_type || '');
    const [dimensionsLy, setDimensionsLy] = useState(
        photo.techDetails?.dimensions_ly !== null && photo.techDetails?.dimensions_ly !== undefined
            ? String(photo.techDetails.dimensions_ly)
            : '',
    );
    const [distanceLy, setDistanceLy] = useState(
        photo.techDetails?.distance_ly !== null && photo.techDetails?.distance_ly !== undefined
            ? String(photo.techDetails.distance_ly)
            : '',
    );
    const [apparentDimensions, setApparentDimensions] = useState(photo.techDetails?.apparent_dimensions || '');
    const [apparentMagnitude, setApparentMagnitude] = useState(
        photo.techDetails?.apparent_magnitude !== null && photo.techDetails?.apparent_magnitude !== undefined
            ? String(photo.techDetails.apparent_magnitude)
            : '',
    );
    const [apparentRadius, setApparentRadius] = useState(
        photo.techDetails?.apparent_radius !== null && photo.techDetails?.apparent_radius !== undefined
            ? String(photo.techDetails.apparent_radius)
            : '',
    );
    const [sourceUrl, setSourceUrl] = useState(photo.techDetails?.source_url || '');

    const [seoDesc, setSeoDesc] = useState(photo.seoDesc || '');
    const [draft, setDraft] = useState(photo.draft || false);

    const handleSave = async () => {
        setSaving(true);
        try {
            const res = await fetch('/api/admin/astrophotos/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: photo.ID,
                    year: photo.year,
                    title: photo.Title,
                    alt: altText,
                    wiki: {
                        description: wikiDesc,
                        source: wikiSource,
                    },
                    tech: {
                        discovery: discovery || null,
                        object_type: objectType || null,
                        dimensions_ly: dimensionsLy ? Number(dimensionsLy) : null,
                        distance_ly: distanceLy ? Number(distanceLy) : null,
                        apparent_dimensions: apparentDimensions || null,
                        apparent_magnitude: apparentMagnitude ? Number(apparentMagnitude) : null,
                        apparent_radius: apparentRadius ? Number(apparentRadius) : null,
                        source_url: sourceUrl || null,
                    },
                    seo: seoDesc,
                    draft: draft,
                }),
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || `Erreur HTTP ${res.status}`);
            }

            toast.success('Les métadonnées ont été enregistrées avec succès.', { title: 'Mise à jour réussie' });
            onSave();
            onClose();
        } catch (e) {
            toast.error((e as Error).message, { title: 'Échec de la sauvegarde' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-mp-ui-black/80 p-4 backdrop-blur-xs">
            <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-mp-glass-border bg-mp-glass-solid shadow-2xl">
                {/* Header */}
                <header className="flex items-center justify-between border-b border-mp-glass-border bg-mp-glass-solid/40 px-5 py-4">
                    <div>
                        <h3 className="font-serif text-base font-bold text-mp-text-heading">
                            Éditer Métadonnées : {photo.Title}
                        </h3>
                        <p className="mt-0.5 font-mono text-[10px] text-mp-text-muted">
                            ID Astrobin : {photo.ID} · Dossier : /assets/astrophotographies/{photo.year}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1 text-mp-text-muted transition-colors hover:bg-mp-glass-border hover:text-mp-text-primary"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </header>

                {/* Tabs */}
                <div className="flex items-center justify-between border-b border-mp-glass-border bg-mp-glass-solid/20 px-4">
                    <div className="flex flex-wrap">
                        <TabButton
                            active={activeTab === 'alt'}
                            onClick={() => setActiveTab('alt')}
                            icon={FileText}
                            label="Texte Alt"
                        />
                        <TabButton
                            active={activeTab === 'wiki'}
                            onClick={() => setActiveTab('wiki')}
                            icon={BookOpen}
                            label="Wikipédia"
                        />
                        <TabButton
                            active={activeTab === 'tech'}
                            onClick={() => setActiveTab('tech')}
                            icon={Database}
                            label="Fiche Tech"
                        />
                        <TabButton
                            active={activeTab === 'seo'}
                            onClick={() => setActiveTab('seo')}
                            icon={Globe}
                            label="SEO Description"
                        />
                    </div>
                    <div className="shrink-0 py-2 pr-2">
                        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-mp-glass-border bg-mp-ui-black/30 px-2.5 py-1.5 text-xs font-semibold text-mp-text-primary transition-all select-none hover:border-mp-accent/50">
                            <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />
                            <span>Brouillon</span>
                        </label>
                    </div>
                </div>

                {/* Scrollable content body */}
                <div className="flex scrollbar-thin flex-1 flex-col gap-4 overflow-y-auto p-5">
                    {/* ALT TEXT TAB */}
                    {activeTab === 'alt' && (
                        <div className="flex flex-col gap-2">
                            <label
                                htmlFor={`${fieldId}-altText`}
                                className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                            >
                                Description alternative (alt text)
                            </label>
                            <p className="mb-1 text-[11px] leading-relaxed text-mp-text-muted">
                                Description textuelle détaillée utilisée pour l'accessibilité (lecteurs d'écran) et le
                                SEO des images.
                            </p>
                            <textarea
                                id={`${fieldId}-altText`}
                                value={altText}
                                onChange={(e) => setAltText(e.target.value)}
                                rows={5}
                                placeholder="Description de l'image (ex: Galaxie spirale vue de face avec des bras bleus très contrastés...)"
                                className="admin-input w-full bg-mp-ui-black/60"
                            />
                        </div>
                    )}

                    {/* WIKIPEDIA TAB */}
                    {activeTab === 'wiki' && (
                        <div className="flex flex-col gap-4">
                            <div className="flex flex-col gap-2">
                                <label
                                    htmlFor={`${fieldId}-wikiDesc`}
                                    className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                                >
                                    Description Wikipédia (FR)
                                </label>
                                <textarea
                                    id={`${fieldId}-wikiDesc`}
                                    value={wikiDesc}
                                    onChange={(e) => setWikiDesc(e.target.value)}
                                    rows={5}
                                    placeholder="Résumé encyclopédique de l'objet..."
                                    className="admin-input w-full bg-mp-ui-black/60 text-xs"
                                />
                            </div>
                            <div className="flex flex-col gap-2">
                                <label
                                    htmlFor={`${fieldId}-wikiSource`}
                                    className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                                >
                                    Lien URL de l'article Wikipédia
                                </label>
                                <input
                                    id={`${fieldId}-wikiSource`}
                                    type="url"
                                    value={wikiSource}
                                    onChange={(e) => setWikiSource(e.target.value)}
                                    placeholder="https://fr.wikipedia.org/wiki/..."
                                    className="admin-input w-full bg-mp-ui-black/60"
                                />
                            </div>
                        </div>
                    )}

                    {/* TECH TAB */}
                    {activeTab === 'tech' && (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor={`${fieldId}-objectType`}
                                    className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                                >
                                    Type d'objet
                                </label>
                                <input
                                    id={`${fieldId}-objectType`}
                                    type="text"
                                    value={objectType}
                                    onChange={(e) => setObjectType(e.target.value)}
                                    placeholder="ex: Galaxie spirale, Nébuleuse, Amas"
                                    className="admin-input w-full bg-mp-ui-black/60"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor={`${fieldId}-discovery`}
                                    className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                                >
                                    Découverte par
                                </label>
                                <input
                                    id={`${fieldId}-discovery`}
                                    type="text"
                                    value={discovery}
                                    onChange={(e) => setDiscovery(e.target.value)}
                                    placeholder="ex: William Herschel en 1784"
                                    className="admin-input w-full bg-mp-ui-black/60"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor={`${fieldId}-dimensionsLy`}
                                    className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                                >
                                    Dimensions (années-lumière)
                                </label>
                                <input
                                    id={`${fieldId}-dimensionsLy`}
                                    type="number"
                                    value={dimensionsLy}
                                    onChange={(e) => setDimensionsLy(e.target.value)}
                                    placeholder="ex: 120000"
                                    className="admin-input w-full bg-mp-ui-black/60"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor={`${fieldId}-distanceLy`}
                                    className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                                >
                                    Distance (années-lumière)
                                </label>
                                <input
                                    id={`${fieldId}-distanceLy`}
                                    type="number"
                                    value={distanceLy}
                                    onChange={(e) => setDistanceLy(e.target.value)}
                                    placeholder="ex: 2540000"
                                    className="admin-input w-full bg-mp-ui-black/60"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor={`${fieldId}-apparentDimensions`}
                                    className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                                >
                                    Dimensions apparentes
                                </label>
                                <input
                                    id={`${fieldId}-apparentDimensions`}
                                    type="text"
                                    value={apparentDimensions}
                                    onChange={(e) => setApparentDimensions(e.target.value)}
                                    placeholder="ex: 65.0 x 60.0"
                                    className="admin-input w-full bg-mp-ui-black/60"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor={`${fieldId}-apparentMagnitude`}
                                    className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                                >
                                    Magnitude apparente
                                </label>
                                <input
                                    id={`${fieldId}-apparentMagnitude`}
                                    type="number"
                                    step="0.01"
                                    value={apparentMagnitude}
                                    onChange={(e) => setApparentMagnitude(e.target.value)}
                                    placeholder="ex: 3.44"
                                    className="admin-input w-full bg-mp-ui-black/60"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor={`${fieldId}-apparentRadius`}
                                    className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                                >
                                    Rayon apparent (arcmin)
                                </label>
                                <input
                                    id={`${fieldId}-apparentRadius`}
                                    type="number"
                                    step="0.1"
                                    value={apparentRadius}
                                    onChange={(e) => setApparentRadius(e.target.value)}
                                    placeholder="ex: 110"
                                    className="admin-input w-full bg-mp-ui-black/60"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor={`${fieldId}-sourceUrl`}
                                    className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                                >
                                    URL Source technique
                                </label>
                                <input
                                    id={`${fieldId}-sourceUrl`}
                                    type="url"
                                    value={sourceUrl}
                                    onChange={(e) => setSourceUrl(e.target.value)}
                                    placeholder="https://..."
                                    className="admin-input w-full bg-mp-ui-black/60"
                                />
                            </div>
                        </div>
                    )}

                    {/* SEO TAB */}
                    {activeTab === 'seo' && (
                        <div className="flex flex-col gap-2">
                            <label
                                htmlFor={`${fieldId}-seoDesc`}
                                className="font-mono text-[10px] tracking-wider text-mp-text-secondary uppercase"
                            >
                                Description SEO (Meta Description)
                            </label>
                            <p className="mb-1 text-[11px] leading-relaxed text-mp-text-muted">
                                Description courte affichée dans les résultats de recherche Google. Idéalement entre 120
                                et 160 caractères.
                            </p>
                            <textarea
                                id={`${fieldId}-seoDesc`}
                                value={seoDesc}
                                onChange={(e) => setSeoDesc(e.target.value)}
                                rows={4}
                                maxLength={250}
                                placeholder="Description pour le référencement..."
                                className="admin-input w-full bg-mp-ui-black/60 text-xs"
                            />
                            <div className="mt-1 text-right font-mono text-[10px] text-mp-text-muted">
                                {seoDesc.length} / 250 caractères
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer buttons */}
                <footer className="flex items-center justify-end gap-3 border-t border-mp-glass-border bg-mp-glass-solid/40 px-5 py-4">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="rounded-md border border-mp-glass-border px-4 py-2 text-xs font-semibold text-mp-text-secondary transition-colors hover:text-mp-text-primary disabled:opacity-50"
                    >
                        Annuler
                    </button>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className="flex items-center gap-1.5 rounded-md border border-mp-accent bg-mp-accent-strong px-5 py-2 text-xs font-semibold text-mp-ui-black shadow-md shadow-mp-accent/15 transition-colors hover:opacity-90 disabled:opacity-50"
                    >
                        {saving ? (
                            <>
                                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                Enregistrement…
                            </>
                        ) : (
                            'Enregistrer les modifications'
                        )}
                    </button>
                </footer>
            </div>
        </div>
    );
}

function TabButton({
    active,
    onClick,
    icon: Icon,
    label,
}: {
    active: boolean;
    onClick: () => void;
    icon: React.ComponentType<any>;
    label: string;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={`flex cursor-pointer items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold transition-all ${
                active
                    ? 'border-mp-accent bg-mp-accent/5 text-mp-accent-strong'
                    : 'border-transparent text-mp-text-muted hover:border-mp-glass-hover-border hover:text-mp-text-secondary'
            }`}
        >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{label}</span>
        </button>
    );
}
