import { Info } from 'lucide-react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import type { AssessmentResponse } from '../../types'

export interface AssessmentCoachContext {
  assessmentId: string | null
  exerciseType: AssessmentResponse['exercise_type']
  response: AssessmentResponse
}

/** Presentation and context boundary for a future coach integration; no chat is performed here. */
export function AssessmentCoachEntry({ context }: { context: AssessmentCoachContext }) {
  return <Card className="assessment-coach-entry" data-exercise-type={context.exerciseType}>
    <div className="assessment-coach-copy">
      <span className="assessment-coach-icon"><Info size={17} aria-hidden="true" /></span>
      <div><span className="page-eyebrow">CONTEXTUAL SUPPORT</span><h2>Want help interpreting this assessment?</h2><p>This space is reserved for a future coach experience. No AI response is generated here.</p></div>
    </div>
    <Button type="button" variant="secondary" disabled aria-label="Ask AI Coach about this assessment; not available yet">
      Ask AI Coach about this assessment <Badge>Coming later</Badge>
    </Button>
  </Card>
}
