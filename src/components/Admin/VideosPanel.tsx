/**
 * Page « Vidéos » de l'admin : liste des vidéos YouTube et tiroir d'édition (fiche, texte, vignette).
 *
 * Responsabilité : lire `/api/admin/videos`, créer, modifier ou supprimer une vidéo, et poser sa vignette
 * (image envoyée ou reprise de YouTube). Même fonctionnement en local (disque) et sur l'admin distant
 * (commits sur `dev`) : les routes passent par `videos-files.ts`.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { VideoFull, VideoListEntry } from '@/lib/admin/videos-files';
import { normalizeForSearch } from '@/lib/admin/command-palette';
import { formatDate } from '@/lib/admin/formats';
import { slugifyTitle } from './editor/preview';
import Field from './editor/Field';
import { withAdminProviders } from './editor/withAdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import { useToast } from './Toast';
import AdminButton, { adminButtonClasses } from './ui/AdminButton';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import Drawer from './ui/Drawer';
import EffectHint from './ui/EffectHint';
import ListThumbnail from './ui/ListThumbnail';
import StatusBadge from './ui/StatusBadge';

interface Props {
    /** Admin distant : chaque enregistrement est un commit sur `dev`. */
    remote: boolean;
}

interface VideoForm {
    slug: string;
    title: string;
    date: string;
    duration: string;
    videoUrl: string;
    categories: string;
    description: string;
    body: string;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const NEW_VIDEO = 'new';

function emptyForm(today: string): VideoForm {
    return {
        slug: '',
        title: '',
        date: today,
        duration: '',
        videoUrl: '',
        categories: 'Astronomie',
        description: '',
        body: '',
    };
}

function toForm(video: VideoFull): VideoForm {
    return {
        slug: video.slug,
        title: video.title,
        date: video.date,
        duration: video.duration,
        videoUrl: video.videoUrl,
        categories: video.categories.join(', '),
        description: video.description,
        body: video.body,
    };
}

async function readError(response: Response): Promise<string> {
    const data = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
    return data?.message ?? data?.error ?? `HTTP ${response.status}`;
}

function VideosPanelInner({ remote }: Props) {
    const toast = useToast();
    const [videos, setVideos] = useState<VideoListEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const response = await fetch('/api/admin/videos');
            if (!response.ok) throw new Error(await readError(response));
            setVideos((await response.json()) as VideoListEntry[]);
        } catch (error) {
            toast.error((error as Error).message, { title: 'Erreur de chargement' });
        } finally {
            setLoading(false);
        }
    }, [toast]);

    useEffect(() => {
        void load();
    }, [load]);

    const rows = useMemo(() => {
        const query = normalizeForSearch(search.trim());
        if (!query) return videos;
        return videos.filter((video) =>
            [video.title, video.slug, ...video.categories].some((field) => normalizeForSearch(field).includes(query)),
        );
    }, [videos, search]);

    const columns: DataTableColumn<VideoListEntry>[] = [
        {
            id: 'title',
            header: 'Vidéo',
            sortValue: (video) => video.title,
            cell: (video) => (
                <div className="flex min-w-0 items-center gap-3">
                    <ListThumbnail urls={video.thumbnailUrls} />
                    <div className="min-w-0">
                        <div className="truncate text-mp-text-heading">{video.title}</div>
                        <div className="truncate font-mono text-xs text-mp-text-muted">{video.slug}</div>
                    </div>
                </div>
            ),
        },
        {
            id: 'date',
            header: 'Date',
            sortValue: (video) => video.date,
            className: 'w-32 whitespace-nowrap',
            cell: (video) => <span className="text-mp-text-muted">{formatDate(video.date)}</span>,
        },
        {
            id: 'duration',
            header: 'Durée',
            className: 'hidden w-20 md:table-cell',
            cell: (video) => <span className="font-mono text-xs">{video.duration || '–'}</span>,
        },
        {
            id: 'categories',
            header: 'Catégories',
            className: 'hidden lg:table-cell',
            cell: (video) => <span className="text-mp-text-muted">{video.categories.join(', ') || '–'}</span>,
        },
        {
            id: 'thumbnail',
            header: 'Vignette',
            className: 'w-28',
            sortValue: (video) => (video.hasThumbnail ? 1 : 0),
            cell: (video) =>
                video.hasThumbnail ? (
                    <StatusBadge tone="success">ok</StatusBadge>
                ) : (
                    <StatusBadge tone="warning">manque</StatusBadge>
                ),
        },
    ];

    const onSaved = (video: VideoFull) => {
        setSelected(video.slug);
        void load();
    };

    return (
        <div className="space-y-6">
            <PageHeader
                page="videos"
                meta={<span className="font-mono text-sm text-mp-text-muted">{videos.length} vidéos</span>}
                actions={
                    <>
                        <AdminButton variant="ghost" onClick={() => void load()} disabled={loading}>
                            {loading ? 'Chargement…' : 'Actualiser'}
                        </AdminButton>
                        <AdminButton variant="primary" onClick={() => setSelected(NEW_VIDEO)}>
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            Nouvelle vidéo
                        </AdminButton>
                    </>
                }
            />

            <label className="flex max-w-md flex-col gap-1 text-sm text-mp-text-muted">
                Rechercher
                <input
                    type="search"
                    placeholder="Titre, slug, catégorie"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    className="admin-input min-h-touch lg:min-h-9"
                />
            </label>

            <DataTable
                caption="Vidéos"
                columns={columns}
                rows={rows}
                getRowId={(video) => video.slug}
                onRowSelect={(video) => setSelected(video.slug)}
                selectedId={selected}
                rowLabel={(video) => `Ouvrir ${video.title}`}
                empty={loading ? 'Chargement…' : 'Aucune vidéo.'}
            />

            {selected && (
                <VideoEditor
                    key={selected}
                    slug={selected === NEW_VIDEO ? null : selected}
                    remote={remote}
                    onClose={() => setSelected(null)}
                    onSaved={onSaved}
                    onDeleted={() => {
                        setSelected(null);
                        void load();
                    }}
                />
            )}
        </div>
    );
}

interface EditorProps {
    /** `null` : nouvelle vidéo. */
    slug: string | null;
    remote: boolean;
    onClose: () => void;
    onSaved: (video: VideoFull) => void;
    onDeleted: () => void;
}

function VideoEditor({ slug, remote, onClose, onSaved, onDeleted }: EditorProps) {
    const toast = useToast();
    const confirm = useConfirm();
    const isNew = slug === null;
    const [today] = useState(() => new Date().toISOString().slice(0, 10));
    const [form, setForm] = useState<VideoForm>(() => emptyForm(today));
    const [initial, setInitial] = useState<VideoForm>(() => emptyForm(today));
    const [revision, setRevision] = useState<string | null>(null);
    const [loading, setLoading] = useState(!isNew);
    const [saving, setSaving] = useState(false);
    const [slugTouched, setSlugTouched] = useState(!isNew);
    const [hasThumbnail, setHasThumbnail] = useState(false);
    const [thumbnailVersion, setThumbnailVersion] = useState(0);
    const [thumbnailBusy, setThumbnailBusy] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isNew) return;
        let cancelled = false;
        (async () => {
            try {
                const response = await fetch(`/api/admin/videos/${slug}`);
                if (!response.ok) throw new Error(await readError(response));
                const video = (await response.json()) as VideoFull;
                if (cancelled) return;
                setForm(toForm(video));
                setInitial(toForm(video));
                setRevision(video.revision);
                setHasThumbnail(video.hasThumbnail);
            } catch (error) {
                toast.error((error as Error).message, { title: 'Lecture impossible' });
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isNew, slug, toast]);

    const dirty = (Object.keys(form) as (keyof VideoForm)[]).some((key) => form[key] !== initial[key]);
    const slugValid = SLUG_RE.test(form.slug);

    const update = (key: keyof VideoForm) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const value = event.target.value;
        setForm((current) => {
            const next = { ...current, [key]: value };
            if (key === 'title' && isNew && !slugTouched) next.slug = slugifyTitle(value);
            return next;
        });
        if (key === 'slug') setSlugTouched(true);
    };

    const requestClose = async () => {
        if (
            dirty &&
            !(await confirm({
                title: 'Abandonner les modifications ?',
                message: 'Les changements non enregistrés seront perdus.',
                confirmLabel: 'Abandonner',
                tone: 'danger',
            }))
        ) {
            return;
        }
        onClose();
    };

    const sendThumbnail = async (request: () => Promise<Response>, success: string) => {
        setThumbnailBusy(true);
        try {
            const response = await request();
            if (!response.ok) throw new Error(await readError(response));
            setHasThumbnail(true);
            setThumbnailVersion((version) => version + 1);
            toast.success(success, { title: 'Vignette enregistrée' });
        } catch (error) {
            toast.error((error as Error).message, { title: 'Vignette refusée' });
        } finally {
            setThumbnailBusy(false);
        }
    };

    const takeYouTubeThumbnail = () =>
        sendThumbnail(
            () =>
                fetch(`/api/admin/videos/${form.slug}/thumbnail`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ videoUrl: form.videoUrl }),
                }),
            'Vignette reprise de YouTube.',
        );

    const uploadThumbnail = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        void sendThumbnail(
            () =>
                fetch(`/api/admin/videos/${form.slug}/thumbnail`, {
                    method: 'PUT',
                    headers: { 'Content-Type': file.type || 'image/jpeg' },
                    body: file,
                }),
            `${file.name} réencodée en JPEG.`,
        );
    };

    const save = async (event?: FormEvent) => {
        event?.preventDefault();
        setSaving(true);
        try {
            const frontmatter = {
                title: form.title,
                date: form.date,
                duration: form.duration,
                videoUrl: form.videoUrl,
                description: form.description,
                categories: form.categories.split(','),
            };
            const response = isNew
                ? await fetch('/api/admin/videos', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ slug: form.slug, frontmatter, body: form.body }),
                  })
                : await fetch(`/api/admin/videos/${slug}`, {
                      method: 'PUT',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ frontmatter, body: form.body, revision }),
                  });
            if (!response.ok) throw new Error(await readError(response));
            const video = (await response.json()) as VideoFull;
            setForm(toForm(video));
            setInitial(toForm(video));
            setRevision(video.revision);
            toast.success(remote ? 'Commit envoyé sur dev.' : 'Fichier écrit.', { title: 'Vidéo enregistrée' });
            onSaved(video);
        } catch (error) {
            toast.error((error as Error).message, { title: 'Échec de l’enregistrement' });
        } finally {
            setSaving(false);
        }
    };

    const remove = async () => {
        if (
            !(await confirm({
                title: `Supprimer « ${form.title} » ?`,
                message: 'La fiche, le texte et la vignette sont supprimés.',
                confirmLabel: 'Supprimer',
                tone: 'danger',
            }))
        ) {
            return;
        }
        const response = await fetch(`/api/admin/videos/${slug}`, { method: 'DELETE' });
        if (!response.ok) {
            toast.error(await readError(response), { title: 'Suppression impossible' });
            return;
        }
        toast.success('Vidéo supprimée.', { title: form.title });
        onDeleted();
    };

    const canSave = !loading && !saving && dirty && slugValid && (!isNew || hasThumbnail);
    const formId = `video-form-${slug ?? NEW_VIDEO}`;

    return (
        <Drawer
            open
            onClose={() => void requestClose()}
            size="full"
            title={isNew ? 'Nouvelle vidéo' : form.title || slug}
            subtitle={isNew ? 'Vignette d’abord, puis la fiche' : `src/content/videos/${slug}.md`}
            footer={
                <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <AdminButton variant="primary" type="submit" form={formId} disabled={!canSave}>
                            {saving ? 'Enregistrement…' : isNew ? 'Créer la vidéo' : 'Enregistrer'}
                        </AdminButton>
                        {!isNew && (
                            <a href={`/videos/${slug}`} className={adminButtonClasses('ghost')}>
                                Page du site
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                        )}
                        {form.videoUrl && (
                            <a href={form.videoUrl} className={adminButtonClasses('ghost')}>
                                YouTube
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                        )}
                        {!isNew && (
                            <AdminButton variant="danger" className="ml-auto" onClick={() => void remove()}>
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                                Supprimer
                            </AdminButton>
                        )}
                    </div>
                    <EffectHint
                        effects={
                            remote
                                ? ['Commit sur dev', 'en ligne à la prochaine mise en production']
                                : ['Écrit src/content/videos', 'à committer']
                        }
                    />
                </div>
            }
        >
            {loading ? (
                <p className="text-sm text-mp-text-muted">Chargement…</p>
            ) : (
                // POURQUOI deux colonnes : en plein écran, vignette et fiche à gauche, textes à droite tiennent sans
                // défiler sur un écran de bureau ; le texte grandit avec son contenu (`field-sizing-content`).
                <form
                    id={formId}
                    onSubmit={(event) => void save(event)}
                    className="mx-auto grid w-full max-w-container gap-8 lg:grid-cols-2 lg:gap-12"
                >
                    <div className="flex flex-col gap-6">
                        <section aria-labelledby={`${formId}-thumbnail`} className="space-y-3">
                            <h3
                                id={`${formId}-thumbnail`}
                                className="font-sans text-sm font-semibold text-mp-text-heading"
                            >
                                Vignette
                            </h3>
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                                <div className="aspect-video w-full shrink-0 overflow-hidden rounded-md border border-mp-border bg-mp-bg sm:w-80">
                                    {hasThumbnail ? (
                                        <img
                                            src={`/api/admin/videos/${form.slug}/thumbnail?v=${thumbnailVersion}`}
                                            alt=""
                                            width={1920}
                                            height={1080}
                                            className="h-full w-full object-cover"
                                        />
                                    ) : (
                                        <div className="flex h-full items-center justify-center text-xs text-mp-text-muted">
                                            Aucune vignette
                                        </div>
                                    )}
                                </div>
                                <div className="flex flex-col items-start gap-2">
                                    <AdminButton
                                        onClick={() => void takeYouTubeThumbnail()}
                                        disabled={thumbnailBusy || !slugValid || !form.videoUrl}
                                    >
                                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                                        Reprendre la vignette YouTube
                                    </AdminButton>
                                    <AdminButton
                                        variant="ghost"
                                        onClick={() => fileInputRef.current?.click()}
                                        disabled={thumbnailBusy || !slugValid}
                                    >
                                        Envoyer une image…
                                    </AdminButton>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept="image/jpeg,image/png,image/webp"
                                        className="hidden"
                                        onChange={uploadThumbnail}
                                        aria-label="Image de la vignette"
                                    />
                                    <EffectHint
                                        effects={[
                                            'JPEG 1920 px',
                                            `src/assets/videos/${form.slug || '…'}.jpg`,
                                            remote ? 'commit sur dev' : 'écrit sur le disque',
                                        ]}
                                    />
                                </div>
                            </div>
                        </section>

                        <section className="grid gap-4 md:grid-cols-6" aria-label="Fiche">
                            <Field label="Titre" className="md:col-span-6">
                                <input className="admin-input" value={form.title} onChange={update('title')} required />
                            </Field>
                            <Field label="URL YouTube" className="md:col-span-6">
                                <input
                                    className="admin-input font-mono"
                                    type="url"
                                    placeholder="https://www.youtube.com/watch?v=…"
                                    value={form.videoUrl}
                                    onChange={update('videoUrl')}
                                    required
                                />
                            </Field>
                            {isNew && (
                                <Field
                                    label="Slug"
                                    hint={slugValid ? undefined : 'a-z, 0-9, -'}
                                    className="md:col-span-6"
                                >
                                    <input
                                        className="admin-input font-mono"
                                        value={form.slug}
                                        onChange={update('slug')}
                                        required
                                        aria-invalid={!slugValid}
                                    />
                                </Field>
                            )}
                            <Field label="Date" className="md:col-span-2">
                                <input
                                    className="admin-input"
                                    type="date"
                                    value={form.date}
                                    onChange={update('date')}
                                    required
                                />
                            </Field>
                            <Field label="Durée" hint="mm:ss" className="md:col-span-2">
                                <input
                                    className="admin-input font-mono"
                                    value={form.duration}
                                    onChange={update('duration')}
                                    placeholder="16:07"
                                />
                            </Field>
                            <Field label="Catégories" hint="virgules" className="md:col-span-2">
                                <input
                                    className="admin-input"
                                    value={form.categories}
                                    onChange={update('categories')}
                                />
                            </Field>
                        </section>
                    </div>
                    <section className="flex flex-col gap-4" aria-label="Textes">
                        <Field label="Description courte" hint="facultative : le texte sert sinon">
                            <input className="admin-input" value={form.description} onChange={update('description')} />
                        </Field>
                        <Field label="Texte">
                            <textarea
                                className="admin-input field-sizing-content min-h-40 leading-relaxed"
                                value={form.body}
                                onChange={update('body')}
                            />
                        </Field>
                    </section>
                    {isNew && !hasThumbnail && (
                        <p className="text-xs text-mp-text-muted lg:col-span-2">
                            Une vidéo sans vignette casserait le build : ajoute la vignette avant de créer la vidéo.
                        </p>
                    )}
                </form>
            )}
        </Drawer>
    );
}

export default withAdminProviders(VideosPanelInner, 'VideosPanel');
