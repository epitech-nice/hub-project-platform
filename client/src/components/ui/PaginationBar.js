import Pagination from './Pagination';

// Pied de liste paginée : « Affichage 1–50 sur 120 outils » + boutons de page (si plus d'une page).
// noun : nom au singulier ; le pluriel ajoute un « s ».
export default function PaginationBar({ page, totalPages, total, pageSize, noun = 'élément', onChange, className = '' }) {
  if (!total) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className={`mt-4 flex flex-col sm:flex-row items-center justify-between gap-3 ${className}`}>
      <p className="text-sm text-text-muted">
        Affichage {from}–{to} sur {total} {noun}{total !== 1 ? 's' : ''}
      </p>
      {totalPages > 1 && <Pagination page={page} totalPages={totalPages} onChange={onChange} />}
    </div>
  );
}
