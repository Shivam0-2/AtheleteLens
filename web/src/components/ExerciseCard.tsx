import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { ExerciseInfo } from '../types'
import { Badge } from './ui/Badge'
import { Card } from './ui/Card'

export function ExerciseCard({ exercise, index = 0 }: { exercise: ExerciseInfo; index?: number }) {
  const titleId = `exercise-card-title-${exercise.key}`
  return (
    <Link
      to={`/assessments/${exercise.key}`}
      className={`exercise-card library-exercise-card library-exercise-card--${index}`}
      aria-labelledby={titleId}
    >
      <Card className="library-exercise-card-surface">
        <div className="library-exercise-card-top">
          <span className="library-exercise-symbol" aria-hidden="true">{exercise.icon}</span>
          <span className="library-exercise-arrow" aria-hidden="true"><ArrowUpRight size={17} /></span>
        </div>
        <div className="library-exercise-card-copy">
          <span className="library-exercise-index">PROTOCOL {String(index + 1).padStart(2, '0')}</span>
          <h2 id={titleId}>{exercise.name}</h2>
          <p>{exercise.description}</p>
        </div>
        <div className="library-exercise-card-footer">
          <Badge className="library-exercise-category">{exercise.focus}</Badge>
          <span className="library-exercise-link-label">View setup <ArrowUpRight size={14} /></span>
        </div>
      </Card>
    </Link>
  )
}
