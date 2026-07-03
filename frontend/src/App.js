import "./App.css";
import Navbar from "./components/Navbar";

import Home from "./pages/Home";
import Appointments from "./pages/Appointments";
import Residents from "./pages/residents";


import { BrowserRouter as Router, Routes, Route,Link} from "react-router-dom";

function App() {
return (
  

<Router>
  <nav>
<Link to="/">Home</Link> |{" "}
<Link to="/appointments">Appointments</Link>
<Link to="/contact">Contact</Link>
</nav>
<Navbar />

<Routes>
<Route path="/" element={<Home />} />
<Route path="/appointments" element={<Appointments />} />
<Route path="/residents" element={<Residents />} />
</Routes>
</Router>
);
}

export default App;
