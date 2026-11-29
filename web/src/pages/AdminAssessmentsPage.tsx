import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { getAdminAssessments } from '../api/client'
import { PageHeading } from '../components/layout/PageContainer'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { LoadingState } from '../components/ui/States'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import type { AdminAssessmentItem, AdminPage } from '../types'
import { dateTime, displayValue, exerciseName } from './adminUtils'

const PAGE_SIZE = 20

export function AdminAssessmentsPage() {
  const [data, setData] = useState<AdminPage<AdminAssessmentItem> | null>(null)
  const [search, setSearch] = useState('')
  const [exerciseType, setExerciseType] = useState('')
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest')
  const [applied, setApplied] = useState({ search: '', exerciseType: '', sort: 'newest' as 'newest' | 'oldest' })
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    getAdminAssessments({ page, pageSize: PAGE_SIZE, search: applied.search, exerciseType: applied.exerciseType, sort: applied.sort })
      .then((result) => { if (active) setData(result) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Assessment directory is unavailable.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [page, applied])

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPage(1)
    setApplied({ search: search.trim(), exerciseType, sort })
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1
  return <div className="page-stack admin-workspace">
    <PageHeading eyebrow="ASSESSMENT MANAGEMENT" title="Assessment records" description="Browse persisted assessments, review their returned quality indicators, and open complete responses." />
    <Card className="admin-filter-card"><form className="admin-filter-form admin-assessment-filters" onSubmit={applyFilters}>
      <label>Search athlete name or email<Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Athlete name or email" /></label>
      <label>Exercise<select value={exerciseType} onChange={(event) => setExerciseType(event.target.value)}><option value="">All exercises</option><option value="push_up">Push-up</option><option value="curl_up">Curl-up</option><option value="vertical_jump">Standing vertical jump</option><option value="standing_broad_jump">Standing broad jump</option></select></label>
      <label>Submitted<select value={sort} onChange={(event) => setSort(event.target.value as 'newest' | 'oldest')}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>
      <Button type="submit">Apply filters</Button>
    </form></Card>
    {loading && <LoadingState label="Loading assessment records…" />}
    {error && <div className="form-error" role="alert">{error}</div>}
    {data && !loading && <>
      <div className="admin-table-summary"><span>{data.total} assessment record{data.total === 1 ? '' : 's'} returned</span><span>Page {page} of {pages}</span></div>
      <Card className="admin-table-card"><Table>
        <TableHead><TableRow><TableHeader>Exercise / athlete</TableHeader><TableHeader>Submitted</TableHeader><TableHeader>Status</TableHeader><TableHeader>Pose tracking</TableHeader><TableHeader>Accepted / rejected</TableHeader><TableHeader>Notes</TableHeader></TableRow></TableHead>
        <TableBody>{data.items.map((item) => <TableRow key={item.assessment_id}>
          <TableCell><Link className="admin-table-link" to={`/admin/assessments/${item.assessment_id}`}>{exerciseName(item.exercise_type)}</Link><span className="admin-table-secondary">{item.athlete_name ?? item.athlete_email ?? 'Legacy or unlinked record'}</span></TableCell>
          <TableCell>{dateTime(item.submitted_at)}</TableCell><TableCell><Badge tone={item.processing_status === 'completed' ? 'success' : 'warning'}>{item.processing_status ?? 'Unavailable'}</Badge></TableCell>
          <TableCell>{displayValue(item.pose_detection_percentage)}{item.pose_detection_percentage === null ? '' : '%'}</TableCell>
          <TableCell>{displayValue(item.accepted_count)} / {displayValue(item.rejected_count)}</TableCell>
          <TableCell>{item.warnings.length ? `${item.warnings.length} warning${item.warnings.length === 1 ? '' : 's'}` : 'None reported'}</TableCell>
        </TableRow>)}</TableBody>
      </Table>{data.items.length === 0 && <p className="admin-empty-copy">No assessment records match these filters.</p>}</Card>
      <div className="admin-pagination"><Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button><span>{page} / {pages}</span><Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage((value) => Math.min(pages, value + 1))}>Next</Button></div>
    </>}
  </div>
}
