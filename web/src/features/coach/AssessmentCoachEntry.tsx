import { ArrowRight, Info } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import type { AssessmentResponse } from '../../types'

export interface AssessmentCoachContext {
  assessmentId: string | null
  exerciseType: AssessmentResponse['exercise_type']
  response: AssessmentResponse
}

/** The API receives only the persisted assessment ID; it loads and authorizes facts server-side. */
export function AssessmentCoachEntry({ context }: { context: AssessmentCoachContext }) {
  const href = context.assessmentId
    ? `/coach?assessment_id=${encodeURIComponent(context.assessmentId)}`
    : '/coach'
  return <Card className="assessment-coach-entry" data-exercise-type={context.exerciseType}>
    <div className="assessment-coach-copy">
      <span className="assessment-coach-icon"><Info size={17} aria-hidden="true" /></span>
      <div><span className="page-eyebrow">CONTEXTUAL SUPPORT</span><h2>Want to discuss this assessment?</h2><p>{context.assessmentId ? 'The coach will load this saved assessment after verifying it belongs to your account.' : 'This result is not linked to a saved record, so it will not be sent as assessment context.'}</p></div>
    </div>
    <Link className="ui-button ui-button-secondary assessment-coach-link" to={href}>Ask AI Coach about this assessment <ArrowRight size={15} /></Link>
  </Card>
}
