import { lazy, Suspense, useEffect } from 'react';
import { Alert, Spin } from 'antd';
import { ProjectListPage } from './pages/ProjectListPage';
import { useWorkshopStore } from './stores/workshopStore';

const BookEditorPage = lazy(() => import('./pages/BookEditorPage').then(page => ({ default: page.BookEditorPage })));

export default function App(): JSX.Element {
  const activeProject = useWorkshopStore((state) => state.activeProject);
  const loading = useWorkshopStore((state) => state.loading);
  const errorMessage = useWorkshopStore((state) => state.errorMessage);
  const clearError = useWorkshopStore((state) => state.clearError);
  const loadProjects = useWorkshopStore((state) => state.loadProjects);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  return (
    <div className="app-root">
      {errorMessage ? (
        <Alert
          className="global-error"
          type="error"
          showIcon
          closable
          message={errorMessage}
          onClose={clearError}
        />
      ) : null}
      {loading && !activeProject ? (
        <div className="centered-screen">
          <Spin size="large" />
        </div>
      ) : activeProject ? (
        <Suspense fallback={<Spin fullscreen />}><BookEditorPage /></Suspense>
      ) : (
        <ProjectListPage />
      )}
    </div>
  );
}
