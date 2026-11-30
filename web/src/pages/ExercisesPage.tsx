import { ArrowUpRight } from 'lucide-react'
import { ExerciseCard } from '../components/ExerciseCard'
import { Card } from '../components/ui/Card'
import { PageHeading } from '../components/layout/PageContainer'
import { exercises } from '../data/exercises'

export function ExercisesPage() {
  return <div className="page-stack foundation-exercise-library">
    <PageHeading
      eyebrow="FOUR MOVEMENT PROTOCOLS"
      title="Assessment library"
      description="Choose a movement assessment to prepare a video and review its recording setup. Results come directly from the assessment service."
    />
    <div className="exercise-grid exercise-grid-large library-exercise-grid" aria-label="Available assessments">
      {exercises.map((exercise, index) => <ExerciseCard key={exercise.key} exercise={exercise} index={index} />)}
    </div>
    <Card className="library-guidance">
      <ArrowUpRight size={16} aria-hidden="true" />
      <p>Each protocol uses different measurements and recording assumptions. Review the setup notes before recording.</p>
    </Card>
  </div>
}
