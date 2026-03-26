import { BrowserRouter as Router, Routes, Route, useLocation } from "react-router-dom";
import { CSSTransition, TransitionGroup } from "react-transition-group";
import { useRef } from "react";

import Portal from "./pages/Portal";
import Login from "./components/Login";
import PayNow from "./pages/PayNow";

function AnimatedRoutes() {
  const location = useLocation();
  const nodeRef = useRef(null); // <-- create a ref

  return (
    <TransitionGroup>
      <CSSTransition
        key={location.pathname}
        classNames="fade"
        timeout={500}
        nodeRef={nodeRef} // <-- pass it here
      >
        <div ref={nodeRef}>
          <Routes location={location}>
            <Route path="/" element={<Portal />} />
            <Route path="/login" element={<Login />} />
            <Route path="/paynow" element={<PayNow />} />
          </Routes>
        </div>
      </CSSTransition>
    </TransitionGroup>
  );
}

function App() {
  return (
    <Router>
      <AnimatedRoutes />
    </Router>
  );
}

export default App;
