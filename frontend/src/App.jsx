import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import StagePage from './pages/StagePage.jsx';
import PlayPage from './pages/PlayPage.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<StagePage />} />
      <Route path="/stage" element={<StagePage />} />
      <Route path="/play" element={<PlayPage />} />
      <Route path="*" element={<Navigate to="/stage" replace />} />
    </Routes>
  );
}
