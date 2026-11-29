import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { getAdminAthletes } from '../api/client'
import { PageHeading } from '../components/layout/PageContainer'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { LoadingState } from '../components/ui/States'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import type { AdminPage, AdminAthlete } from '../types'
import { dateTime, displayValue } from './adminUtils'

const PAGE_SIZE = 20

export function AdminAthletesPage() {
  const [data, setData] = useState<AdminPage<AdminAthlete> | null>(null)
  const [search, setSearch] = useState('')
  const [sport, setSport] = useState('')
  const [profileStatus, setProfileStatus] = useState('')
  const [applied, setApplied] = useState({ search: '', sport: '', profileStatus: '' })
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    getAdminAthletes({ page, pageSize: PAGE_SIZE, search: applied.search, sport: applied.sport, profileStatus: applied.profileStatus as 'complete' | 'incomplete' | undefined })
      .then((result) => { if (active) setData(result) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Athlete directory is unavailable.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [page, applied])

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPage(1)
    setApplied({ search: search.trim(), sport: sport.trim(), profileStatus })
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1
  return <div className="page-stack admin-workspace">
    <PageHeading eyebrow="ATHLETE MANAGEMENT" title="Athlete directory" description="Search authenticated athlete accounts and review profile completion and assessment volume." />
    <Card className="admin-filter-card"><form className="admin-filter-form" onSubmit={applyFilters}>
      <label>Search name or email<Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or email" /></label>
      <label>Primary sport<Input value={sport} onChange={(event) => setSport(event.target.value)} placeholder="Any sport" /></label>
      <label>Profile status<select value={profileStatus} onChange={(event) => setProfileStatus(event.target.value)}><option value="">All profiles</option><option value="complete">Complete</option><option value="incomplete">Incomplete</option></select></label>
      <Button type="submit">Apply filters</Button>
    </form></Card>
    {loading && <LoadingState label="Loading athlete accounts…" />}
    {error && <div className="form-error" role="alert">{error}</div>}
    {data && !loading && <>
      <div className="admin-table-summary"><span>{data.total} athlete account{data.total === 1 ? '' : 's'} returned</span><span>Page {page} of {pages}</span></div>
      <Card className="admin-table-card"><Table>
        <TableHead><TableRow><TableHeader>Athlete</TableHeader><TableHeader>Registered</TableHeader><TableHeader>Primary sport</TableHeader><TableHeader>Profile</TableHeader><TableHeader>Assessments</TableHeader><TableHeader>Account</TableHeader></TableRow></TableHead>
        <TableBody>{data.items.map((athlete) => <TableRow key={athlete.athlete_id}>
          <TableCell><Link className="admin-table-link" to={`/admin/athletes/${athlete.athlete_id}`}>{athlete.full_name ?? 'Profile not completed'}</Link><span className="admin-table-secondary">{athlete.email}</span></TableCell>
          <TableCell>{dateTime(athlete.registered_at)}</TableCell><TableCell>{displayValue(athlete.primary_sport)}</TableCell>
          <TableCell><Badge tone={athlete.profile_completion_status === 'complete' ? 'success' : 'warning'}>{athlete.profile_completion_status} · {athlete.profile_completion_percentage}%</Badge></TableCell>
          <TableCell>{athlete.assessment_count}</TableCell><TableCell><Badge tone={athlete.is_active ? 'success' : 'neutral'}>{athlete.is_active ? 'Active' : 'Inactive'}</Badge></TableCell>
        </TableRow>)}</TableBody>
      </Table>{data.items.length === 0 && <p className="admin-empty-copy">No athlete accounts match these filters.</p>}</Card>
      <div className="admin-pagination"><Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button><span>{page} / {pages}</span><Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage((value) => Math.min(pages, value + 1))}>Next</Button></div>
    </>}
  </div>
}
