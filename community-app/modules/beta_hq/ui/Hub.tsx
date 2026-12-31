/** /beta-hq opens To test when it is on, else My scorecard. */
import { Navigate } from 'react-router';
import { isSwitchOn } from '@/core/public';

export default function Hub() {
  return <Navigate to={isSwitchOn('beta_to_test') ? '/beta-hq/to-test' : '/beta-hq/scorecard'} replace />;
}
