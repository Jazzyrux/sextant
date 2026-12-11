import { t } from '../../../i18n/index.js';
import { IleVue } from '../../components/coquille/ile-vue.tsx';
import SplitFlapText from '../../../ui/views/panels/SplitFlapText.vue';

/** The top-centre loading status: a split-flap label and its detail line. */
export function StatutChargement({
  loading,
}: {
  loading: {
    hidden: boolean;
    state?: string | null;
    label: string;
    detail: string;
    stopped?: boolean;
  } | null;
}) {
  return (
    <div
      id="global-loading-status"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      hidden={loading ? loading.hidden : true}
      data-state={loading?.state ?? undefined}
    >
      <IleVue
        composant={SplitFlapText}
        props={{
          id: 'global-loading-label',
          text: loading ? loading.label : t('LOADING LIVE DATA'),
          stopped: Boolean(loading?.stopped),
        }}
      />
      <span id="global-loading-detail">{loading ? loading.detail : ''}</span>
    </div>
  );
}
