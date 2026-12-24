import { type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import PrivateRoute from './components/common/PrivateRoute';
import Footer from './components/common/Footer';
import AgeConsentModal from './components/common/AgeConsentModal';
import TermsReconsentModal from './components/common/TermsReconsentModal';
import ScrollToTop from './components/common/ScrollToTop';
import AnalyticsTracker from './components/common/AnalyticsTracker';
import AnchorAdSlot from './components/common/AnchorAdSlot';
import { AdContentProvider } from './components/common/AdContent';
import HomePage from './pages/HomePage';
import OAuthCallbackPage from './pages/OAuthCallbackPage';
import NicknamePage from './pages/NicknamePage';
import MyPage from './pages/MyPage';
import MapPage from './pages/MapPage';
import CctvMapPage from './pages/CctvMapPage';
import RadarPage from './pages/RadarPage';
import FishingZonesMapPage from './pages/FishingZonesMapPage';
import NearbyFacilitiesPage from './pages/NearbyFacilitiesPage';
import Point3dPage from './pages/Point3dPage';
import Point3dMapPage from './pages/Point3dMapPage';
import MarineMapPage from './pages/MarineMapPage';
import AdminPage from './pages/admin/AdminPage';
import InquiryPage from './pages/InquiryPage';
import CommunityPage from './pages/CommunityPage';
import NoticePage from './pages/NoticePage';
import CatchPostPage from './pages/CatchPostPage';
import FreePostPage from './pages/FreePostPage';
import PrivacyPage from './pages/PrivacyPage';
import TermsPage from './pages/TermsPage';
import OpenDataPage from './pages/OpenDataPage';
import AccountDeletionPage from './pages/AccountDeletionPage';
import GuideListPage from './pages/GuideListPage';
import FishRegulationPage from './pages/FishRegulationPage';
import FishIdPage from './pages/FishIdPage';
import SpeciesComparePage, { SpeciesCompareListPage } from './pages/SpeciesComparePage';
import TacklePage from './pages/TacklePage';
import TackleProductPage from './pages/TackleProductPage';
import GuideDetailPage from './pages/GuideDetailPage';
import AboutListPage from './pages/AboutListPage';
import AboutDetailPage from './pages/AboutDetailPage';
import LoginPage from './pages/LoginPage';
import NotFoundPage from './pages/NotFoundPage';
import './App.css';

function NicknameGuard({ children }: { children: ReactNode }) {
  const { needsNickname, isInitializing } = useAuth();
  const { pathname } = useLocation();
  const exempt = pathname === '/nickname' || pathname.startsWith('/oauth') || pathname === '/terms' || pathname === '/privacy';
  if (!isInitializing && needsNickname && !exempt) {
    return <Navigate to="/nickname" replace />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <AdContentProvider>
        <BrowserRouter>
          <ScrollToTop />
          <AnalyticsTracker />
          <NicknameGuard>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/oauth/callback" element={<OAuthCallbackPage />} />
              <Route path="/oauth/naver/callback" element={<OAuthCallbackPage />} />
              <Route path="/nickname" element={<PrivateRoute><NicknamePage /></PrivateRoute>} />
              <Route path="/my" element={<PrivateRoute><MyPage /></PrivateRoute>} />
              {/* 지도 데이터(포인트 좌표·낚시금지구역)는 로그인 필수 API 라 PrivateRoute 로 감싼다.
                  감싸는 진짜 이유는 리다이렉트가 아니라 "대기"다 — 이 페이지들은 window.open 으로
                  열리는 팝업이고, 팝업은 부모의 메모리 토큰을 물려받지 못해 AuthProvider 의
                  silentRefresh(httpOnly refresh 쿠키)로 토큰을 새로 받는다. 그 사이에 지도가
                  먼저 마운트되면 Authorization 헤더 없이 요청이 나가 401 이 된다.
                  PrivateRoute 는 isInitializing 동안 렌더를 미루므로 그 경합이 사라진다.
                  CCTV 는 정부 공개 데이터라 API 가 공개이므로 감싸지 않는다. */}
              <Route path="/map" element={<PrivateRoute><MapPage /></PrivateRoute>} />
              <Route path="/map/cctv" element={<CctvMapPage />} />
              {/* 비구름 — 기상청 레이더(관측)와 초단기예보(예측). 로그인 필수. */}
              <Route path="/radar" element={<PrivateRoute><RadarPage /></PrivateRoute>} />
              <Route path="/map/fishing-zones" element={<PrivateRoute><FishingZonesMapPage /></PrivateRoute>} />
              {/* 주변 편의시설 — 화장실·주차장·약국. 원본은 공공데이터지만 55,860건을
                  좌표째로 긁어갈 창구를 열어 둘 이유가 없어 로그인 필수로 둔다. */}
              <Route path="/map/facilities" element={<PrivateRoute><NearbyFacilitiesPage /></PrivateRoute>} />
              {/* 해양 정보 — 수온·적조·해파리. 편의시설과 같은 이유로 PrivateRoute 다:
                  /marine/temp 가 로그인 필수 API 라 비로그인 진입 시 빈 지도가 된다. */}
              <Route path="/map/marine" element={<PrivateRoute><MarineMapPage /></PrivateRoute>} />
              {/* 포인트 3D 보기 — 장면 파일이 직접 만든 자료라 로그인 필수. */}
              <Route path="/map/3d" element={<PrivateRoute><Point3dMapPage /></PrivateRoute>} />
              <Route path="/map/3d/:pointId" element={<PrivateRoute><Point3dPage /></PrivateRoute>} />
              <Route path="/admin" element={<PrivateRoute><AdminPage /></PrivateRoute>} />
              <Route path="/inquiry" element={<PrivateRoute><InquiryPage /></PrivateRoute>} />
              <Route path="/community" element={<CommunityPage />} />
              <Route path="/notices" element={<NoticePage />} />
              <Route path="/catch-posts" element={<CatchPostPage />} />
              <Route path="/free-posts" element={<FreePostPage />} />
              {/* 공개 가이드 — 로그인 없이 읽힌다. 검색엔진·광고 심사가 보는 화면. */}
              <Route path="/regulations" element={<FishRegulationPage />} />
              <Route path="/fish-id" element={<PrivateRoute><FishIdPage /></PrivateRoute>} />
              <Route path="/compare" element={<SpeciesCompareListPage />} />
              <Route path="/compare/:id" element={<SpeciesComparePage />} />
              <Route path="/tackle" element={<TacklePage />} />
              <Route path="/tackle/products/:id" element={<TackleProductPage />} />
              <Route path="/guide" element={<GuideListPage />} />
              <Route path="/guide/:slug" element={<GuideDetailPage />} />
              <Route path="/about" element={<AboutListPage />} />
              <Route path="/about/:slug" element={<AboutDetailPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/open-data" element={<OpenDataPage />} />
              {/* Play Console 데이터 안전 설문의 "계정 삭제 요청 URL" 로 제출한다. 로그인 없이
                  접근할 수 있어야 하므로 PrivateRoute 로 감싸면 안 된다. */}
              <Route path="/account-deletion" element={<AccountDeletionPage />} />
              <Route path="/login" element={<LoginPage />} />
              {/* 어느 라우트와도 안 맞는 주소. 이 화면이 없으면 <Routes> 가 아무것도
                  렌더하지 않아 Footer 와 하단 배너만 남은 백지가 된다 — AdSense 가
                  "게시자 콘텐츠가 없는 화면의 광고" 로 보는 상태다. 반드시 맨 끝에 둔다. */}
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
            <Footer />
            {/* 앱의 앵커 배너와 같은 자리. Routes 바깥이라 화면을 옮겨도 유지된다. */}
            <AnchorAdSlot />
            <TermsReconsentModal />
            <AgeConsentModal />
          </NicknameGuard>
        </BrowserRouter>
      </AdContentProvider>
    </AuthProvider>
  );
}
