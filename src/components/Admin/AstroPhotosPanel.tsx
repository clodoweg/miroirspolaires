/**
 * Liste des astrophotos de l'admin : lecture du catalogue (CSV AstroBin) et de sa complétude.
 *
 * Responsabilité : filtrer par ce qui manque, afficher un tableau sans défilement horizontal et, au clic sur une
 * ligne, un tiroir avec la liste de contrôle de la photo et ses actions (éditer la fiche, retraiter la photo,
 * ouvrir AstroBin). « Éditer la fiche » remplace le détail par le formulaire dans ce même tiroir. Le CSV n'est jamais édité ici (voir `.claude/rules/admin-api.md`).
 */
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import AdminProviders from './AdminProviders';
import AstroAnnotationCell from './AstroAnnotationCell';
import AstroRefreshButton from './AstroRefreshButton';
import ClaudeCodeNotice from './ClaudeCodeNotice';
import PageHeader from './PageHeader';
import { useToast } from './Toast';
import { WEB_IMAGES_CHANGED_EVENT } from './WebImagesReminder';
import Field from './editor/Field';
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
    const [editing, setEditing] = useState(false);
    const [saving, setSaving] = useState(false);
    const editorFormId = useId();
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

    const selectPhoto = (id: string | null) => {
        setSelectedId(id);
        setEditing(false);
    };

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
                onRowSelect={(photo) => selectPhoto(photo.ID)}
                selectedId={selectedId}
                rowLabel={(photo) => `Ouvrir ${photo.Title}`}
                empty={loading ? 'Lecture du catalogue…' : 'Aucune photo ne correspond.'}
            />

            <Drawer
                open={selected !== null}
                onClose={() => selectPhoto(null)}
                title={selected?.Title ?? ''}
                subtitle={
                    selected
                        ? `${selected.ID} · ${editing ? 'édition de la fiche' : selected.Type || 'type inconnu'}`
                        : undefined
                }
                size="lg"
                footer={
                    selected &&
                    (editing ? (
                        <EditorActions formId={editorFormId} saving={saving} onCancel={() => setEditing(false)} />
                    ) : (
                        renderPhotoActions(selected, remote, () => setEditing(true))
                    ))
                }
            >
                {selected &&
                    (editing ? (
                        <MetadataEditor
                            key={selected.ID}
                            photo={selected}
                            formId={editorFormId}
                            onSavingChange={setSaving}
                            onSaved={() => {
                                setEditing(false);
                                void load();
                            }}
                        />
                    ) : (
                        <PhotoDetails photo={selected} />
                    ))}
            </Drawer>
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

/** Valeur numérique de la fiche technique en texte de champ (vide si absente). */
function numberToField(value: number | null | undefined): string {
    return value === null || value === undefined ? '' : String(value);
}

interface MetadataEditorProps {
    photo: CsvPhoto;
    /** Identifiant du `<form>`, que le bouton « Enregistrer » du pied du tiroir vise par son attribut `form`. */
    formId: string;
    onSavingChange: (saving: boolean) => void;
    onSaved: () => void;
}

// POURQUOI dans le tiroir et non dans une modale : la modale s'ouvrait derrière le tiroir (`<dialog>` en couche
// supérieure) et dédoublait la fiche. L'édition remplace le détail sur place ; le pied du tiroir porte les boutons.
function MetadataEditor({ photo, formId, onSavingChange, onSaved }: MetadataEditorProps) {
    const toast = useToast();

    const [altText, setAltText] = useState(photo.altText || '');
    const [wikiDesc, setWikiDesc] = useState(photo.wikiDesc || '');
    const [wikiSource, setWikiSource] = useState(photo.wikiSource || '');
    const [discovery, setDiscovery] = useState(photo.techDetails?.discovery || '');
    const [objectType, setObjectType] = useState(photo.techDetails?.object_type || '');
    const [dimensionsLy, setDimensionsLy] = useState(numberToField(photo.techDetails?.dimensions_ly));
    const [distanceLy, setDistanceLy] = useState(numberToField(photo.techDetails?.distance_ly));
    const [apparentDimensions, setApparentDimensions] = useState(photo.techDetails?.apparent_dimensions || '');
    const [apparentMagnitude, setApparentMagnitude] = useState(numberToField(photo.techDetails?.apparent_magnitude));
    const [apparentRadius, setApparentRadius] = useState(numberToField(photo.techDetails?.apparent_radius));
    const [sourceUrl, setSourceUrl] = useState(photo.techDetails?.source_url || '');
    const [seoDesc, setSeoDesc] = useState(photo.seoDesc || '');
    const [draft, setDraft] = useState(photo.draft || false);

    const handleSubmit = async () => {
        onSavingChange(true);
        try {
            const res = await fetch('/api/admin/astrophotos/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: photo.ID,
                    year: photo.year,
                    title: photo.Title,
                    alt: altText,
                    wiki: { description: wikiDesc, source: wikiSource },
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
                    draft,
                }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || `Erreur HTTP ${res.status}`);
            }
            toast.success('Les métadonnées ont été enregistrées avec succès.', { title: 'Mise à jour réussie' });
            onSaved();
        } catch (e) {
            toast.error((e as Error).message, { title: 'Échec de la sauvegarde' });
        } finally {
            onSavingChange(false);
        }
    };

    return (
        <form
            id={formId}
            onSubmit={(event) => {
                event.preventDefault();
                void handleSubmit();
            }}
            className="flex flex-col gap-6"
        >
            <p className="font-mono text-xs text-mp-text-muted">Dossier : /assets/astrophotographies/{photo.year}</p>

            <EditorSection title="Texte alternatif">
                <Field label="Description alternative" hint="lecteurs d’écran et SEO des images">
                    <textarea
                        value={altText}
                        onChange={(e) => setAltText(e.target.value)}
                        rows={4}
                        placeholder="Galaxie spirale vue de face, bras bleus très contrastés…"
                        className="admin-input w-full text-sm tracking-normal normal-case"
                    />
                </Field>
            </EditorSection>

            <EditorSection title="Wikipédia">
                <Field label="Description (FR)">
                    <textarea
                        value={wikiDesc}
                        onChange={(e) => setWikiDesc(e.target.value)}
                        rows={5}
                        placeholder="Résumé encyclopédique de l’objet…"
                        className="admin-input w-full text-sm tracking-normal normal-case"
                    />
                </Field>
                <Field label="Lien de l’article">
                    <input
                        type="url"
                        value={wikiSource}
                        onChange={(e) => setWikiSource(e.target.value)}
                        placeholder="https://fr.wikipedia.org/wiki/…"
                        className="admin-input w-full text-sm tracking-normal normal-case"
                    />
                </Field>
            </EditorSection>

            <EditorSection title="Fiche technique">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <TextField
                        label="Type d’objet"
                        value={objectType}
                        onChange={setObjectType}
                        placeholder="Galaxie spirale, nébuleuse…"
                    />
                    <TextField
                        label="Découverte par"
                        value={discovery}
                        onChange={setDiscovery}
                        placeholder="William Herschel en 1784"
                    />
                    <TextField
                        label="Dimensions (al)"
                        type="number"
                        value={dimensionsLy}
                        onChange={setDimensionsLy}
                        placeholder="120000"
                    />
                    <TextField
                        label="Distance (al)"
                        type="number"
                        value={distanceLy}
                        onChange={setDistanceLy}
                        placeholder="2540000"
                    />
                    <TextField
                        label="Dimensions apparentes"
                        value={apparentDimensions}
                        onChange={setApparentDimensions}
                        placeholder="65.0 x 60.0"
                    />
                    <TextField
                        label="Magnitude apparente"
                        type="number"
                        step="0.01"
                        value={apparentMagnitude}
                        onChange={setApparentMagnitude}
                        placeholder="3.44"
                    />
                    <TextField
                        label="Rayon apparent (arcmin)"
                        type="number"
                        step="0.1"
                        value={apparentRadius}
                        onChange={setApparentRadius}
                        placeholder="110"
                    />
                    <TextField
                        label="URL de la source"
                        type="url"
                        value={sourceUrl}
                        onChange={setSourceUrl}
                        placeholder="https://…"
                    />
                </div>
            </EditorSection>

            <EditorSection title="Description SEO">
                <Field label="Meta description" hint={`${seoDesc.length} / 250 · idéalement 120 à 160`}>
                    <textarea
                        value={seoDesc}
                        onChange={(e) => setSeoDesc(e.target.value)}
                        rows={3}
                        maxLength={250}
                        placeholder="Description pour le référencement…"
                        className="admin-input w-full text-sm tracking-normal normal-case"
                    />
                </Field>
            </EditorSection>

            <label className="flex min-h-touch cursor-pointer items-center gap-2 text-sm text-mp-text-heading lg:min-h-9">
                <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />
                Brouillon (masquée du site public)
            </label>
        </form>
    );
}

function EditorSection({ title, children }: { title: string; children: ReactNode }) {
    return (
        <fieldset className="flex flex-col gap-3">
            <legend className="mb-3 font-sans text-sm font-semibold text-mp-text-heading">{title}</legend>
            {children}
        </fieldset>
    );
}

interface TextFieldProps {
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    type?: 'text' | 'number' | 'url';
    step?: string;
}

function TextField({ label, value, onChange, placeholder, type = 'text', step }: TextFieldProps) {
    return (
        <Field label={label}>
            <input
                type={type}
                step={step}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                className="admin-input w-full text-sm tracking-normal normal-case"
            />
        </Field>
    );
}

function EditorActions({ formId, saving, onCancel }: { formId: string; saving: boolean; onCancel: () => void }) {
    return (
        <div className="flex flex-wrap items-center justify-end gap-2">
            <AdminButton variant="ghost" onClick={onCancel} disabled={saving}>
                Annuler
            </AdminButton>
            <AdminButton variant="primary" type="submit" form={formId} disabled={saving}>
                {saving ? 'Enregistrement…' : 'Enregistrer'}
            </AdminButton>
        </div>
    );
}
