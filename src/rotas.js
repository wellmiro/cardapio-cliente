import { BrowserRouter, Route, Routes } from "react-router-dom";
import Home from "./pages/home/home.jsx";
import Checkout from "./pages/checkout/checkout.jsx";
import Historico from "./pages/historico/historico.jsx";
import Whatsapp from "./pages/whatsapp/whatsapp.jsx";
import Localizacao from "./pages/localizacao/localizacao.jsx";

function Rotas() {
    return (
        <BrowserRouter>
            <Routes>
                <Route path="/cardapio_digital/:id" element={<Home />} />
                <Route path="/checkout" element={<Checkout />} />

                {/* ✅ CORRETO */}
                <Route path="/cardapio_digital/:id/historico" element={<Historico />} />

                <Route path="/historico" element={<Historico />} />

                {/* Páginas públicas do robô do WhatsApp e do GPS do motoboy */}
                <Route path="/whatsapp/:slug" element={<Whatsapp />} />
                <Route path="/localizacao/:id_pedido" element={<Localizacao />} />
            </Routes>
        </BrowserRouter>
    );
}

export default Rotas;