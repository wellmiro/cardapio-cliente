import { Component, useEffect, useState, useContext, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import Navbar from "../../components/navbar/navbar.jsx";
import api from "../../services/api.js";
import { gerarUUID } from "../../utils/uuid.js";
import { CartContext } from "../../contexts/cart-context.jsx";
import AlertModal from "../../components/alert-modal/AlertModal.jsx";
import ErrorBoundary from "../../components/error-boundary/ErrorBoundary.jsx";
import { lerPerfilCliente, salvarPerfilCliente } from "../../utils/storage.js";

import { MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";

import icon from "leaflet/dist/images/marker-icon.png";
import iconShadow from "leaflet/dist/images/marker-shadow.png";
import "./checkout.css";

// Agrupa os adicionais escolhidos pelo nome do grupo (ex: "Tamanho", "Complementos")
function agruparAdicionais(lista = []) {
    const mapa = new Map();
    lista.forEach(a => {
        const chave = a.id_opcao ?? a.descricao_opcao ?? a.grupo ?? "";
        if (!mapa.has(chave)) {
            mapa.set(chave, { descricao: a.descricao_opcao ?? a.grupo ?? "", itens: [] });
        }
        mapa.get(chave).itens.push(a);
    });
    return Array.from(mapa.values());
}

const DefaultIcon = L.icon({
    iconUrl: icon,
    shadowUrl: iconShadow,
    iconSize: [25, 41],
    iconAnchor: [12, 41]
});

L.Marker.prototype.options.icon = DefaultIcon;

// Posição padrão do mapa quando ainda não há localização (Pilar do Sul - SP)
const POSICAO_PADRAO = [-23.8136, -47.7156];

// A Esri mostra "Map data not yet available" em zoom alto em áreas rurais
const ZOOM_MAXIMO_SATELITE = 17;
const ZOOM_MAXIMO_MAPA = 19;
const ENDERECO_RURAL_PADRAO = "Área Rural / Estrada sem nome";

// Camadas do mapa: Satélite (padrão, mostra estradas de terra e sítios) e Mapa de ruas (opcional).
// Sem LayersControl/LayerGroup: a troca é feita por um botão React simples (estado "mapa" | "satelite"),
// e cada camada usa `key` própria para o react-leaflet montar/desmontar sem conflito.
function CamadasMapa({ camada }) {
    if (camada === "satelite") {
        return (
            <>
                <TileLayer
                    key="satelite-base"
                    attribution="Tiles &copy; Esri"
                    url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                    maxZoom={ZOOM_MAXIMO_MAPA}
                    maxNativeZoom={ZOOM_MAXIMO_SATELITE}
                />
                <TileLayer
                    key="satelite-nomes"
                    url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
                    maxZoom={ZOOM_MAXIMO_MAPA}
                    maxNativeZoom={ZOOM_MAXIMO_SATELITE}
                />
            </>
        );
    }

    return (
        <TileLayer
            key="mapa-ruas"
            attribution="&copy; OpenStreetMap"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={ZOOM_MAXIMO_MAPA}
            maxNativeZoom={ZOOM_MAXIMO_MAPA}
        />
    );
}

const fmt = (v) => Number(v || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
});

function parseCoord(valor) {
    if (valor === null || valor === undefined || valor === "") return null;
    const num = parseFloat(String(valor).replace(",", "."));
    return isNaN(num) ? null : num;
}

function parsearLocalizacao(texto) {
    const t = texto.trim();

    const googleRegex = /@(-?\d+\.\d+),(-?\d+\.\d+)|[?&](?:q|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/;
    const gm = t.match(googleRegex);

    if (gm) {
        const lat = parseFloat(gm[1] || gm[3]);
        const lng = parseFloat(gm[2] || gm[4]);

        if (!isNaN(lat) && !isNaN(lng)) return { lat, lng };
    }

    const coordRegex = /(-?\d{1,3}[.,]\d+)[,\s]+(-?\d{1,3}[.,]\d+)/;
    const cm = t.match(coordRegex);

    if (cm) {
        const lat = parseFloat(cm[1].replace(",", "."));
        const lng = parseFloat(cm[2].replace(",", "."));

        if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
            return { lat, lng };
        }
    }

    const appleRegex = /ll=(-?\d+[.,]\d+),(-?\d+[.,]\d+)/;
    const am = t.match(appleRegex);

    if (am) {
        return {
            lat: parseFloat(am[1].replace(",", ".")),
            lng: parseFloat(am[2].replace(",", "."))
        };
    }

    return null;
}

function estadoParaUf(addr) {
    let estado = addr.state_code || "";

    if (!estado && addr.state) {
        const statesMap = {
            "São Paulo": "SP",
            "Rio de Janeiro": "RJ",
            "Minas Gerais": "MG",
            "Paraná": "PR"
        };

        estado = statesMap[addr.state] || addr.state.substring(0, 2).toUpperCase();
    }

    return estado.toUpperCase();
}

function formatarNomeProprio(valor) {
    const palavrasMinusculas = ["da", "de", "do", "das", "dos", "e"];

    return valor
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim()
        .split(" ")
        .map((parte, index) => {
            if (index > 0 && palavrasMinusculas.includes(parte)) {
                return parte;
            }

            return parte.charAt(0).toUpperCase() + parte.slice(1);
        })
        .join(" ");
}

// ===== Pix pendente (sobrevive a reload / aba descartada pelo navegador do celular) =====
const PIX_PENDENTE_KEY = "pix_pendente";
const PIX_PENDENTE_TTL_MS = 60 * 60 * 1000; // 1 hora

function salvarPixPendente(dados) {
    try {
        localStorage.setItem(PIX_PENDENTE_KEY, JSON.stringify({ ...dados, criadoEm: Date.now() }));
    } catch (e) {
        console.error("Não foi possível salvar o Pix pendente:", e);
    }
}

function lerPixPendente() {
    try {
        const bruto = localStorage.getItem(PIX_PENDENTE_KEY);
        if (!bruto) return null;

        const dados = JSON.parse(bruto);
        if (!dados?.mpPaymentId || Date.now() - (dados.criadoEm || 0) > PIX_PENDENTE_TTL_MS) {
            localStorage.removeItem(PIX_PENDENTE_KEY);
            return null;
        }
        return dados;
    } catch (e) {
        localStorage.removeItem(PIX_PENDENTE_KEY);
        return null;
    }
}

function limparPixPendente() {
    try {
        localStorage.removeItem(PIX_PENDENTE_KEY);
    } catch (e) { /* ignora */ }
}

// ===== Entregador (motoboy) — telefone e WhatsApp =====
function telefoneComDDI(tel) {
    let d = String(tel || "").replace(/\D/g, "").replace(/^0+/, "");
    if (!d) return "";
    if (!(d.startsWith("55") && d.length >= 12)) d = "55" + d;
    return d;
}

function formatarTelefone(tel) {
    let d = String(tel || "").replace(/\D/g, "");
    if (d.startsWith("55") && d.length > 11) d = d.slice(2);
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return String(tel || "");
}

function linkWhatsApp(tel, mensagem) {
    return `https://wa.me/${telefoneComDDI(tel)}?text=${encodeURIComponent(mensagem)}`;
}

// Centraliza o mapa quando a posição muda por código (GPS, busca, CEP, toque).
function MapRefresher({ center }) {
    const map = useMap();
    const jaIniciouRef = useRef(false);

    useEffect(() => {
        if (!Array.isArray(center) || center.length < 2) return undefined;

        const lat = Number(center[0]);
        const lng = Number(center[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;

        let cancelado = false;
        try {
            const zoomBruto = jaIniciouRef.current ? Number(map.getZoom()) : 17;
            const zoomAtual = Number.isFinite(zoomBruto) ? Math.min(zoomBruto, ZOOM_MAXIMO_MAPA) : 17;
            jaIniciouRef.current = true;
            map.setView([lat, lng], zoomAtual, { animate: false });
        } catch (e) {
            console.error("Erro ao centralizar o mapa", e);
        }

        const t1 = setTimeout(() => {
            if (cancelado) return;
            try { map.invalidateSize(); } catch (e) { /* mapa já foi removido */ }
        }, 300);

        return () => {
            cancelado = true;
            clearTimeout(t1);
        };
    }, [center, map]);

    return null;
}

// Tocar em qualquer ponto do mapa leva o pino (fixo no centro) até lá
function CliqueMapa({ onSelect }) {
    useMapEvents({
        click(e) {
            try {
                const r = onSelect(e.latlng.lat, e.latlng.lng);
                if (r && typeof r.catch === "function") r.catch(err => console.error("Erro ao selecionar ponto no mapa", err));
            } catch (err) {
                console.error("Erro ao selecionar ponto no mapa", err);
            }
        }
    });

    return null;
}

// Padrão Uber/iFood: o pino fica parado no centro e o cliente arrasta o MAPA por baixo dele.
// Ao soltar, o centro do mapa vira o local da entrega.
// dragend só acontece por gesto do cliente (mover o mapa por código não dispara)
function ArrastarMapaParaEscolher({ onSelect }) {
    const map = useMapEvents({
        dragend() {
            try {
                const c = map.getCenter();
                const r = onSelect(c.lat, c.lng);
                if (r && typeof r.catch === "function") r.catch(err => console.error("Erro ao arrastar o mapa", err));
            } catch (err) {
                console.error("Erro ao arrastar o mapa", err);
            }
        }
    });

    return null;
}

// Isola qualquer falha do mapa: se o Leaflet quebrar, só o mapa some (com botão para recarregá-lo)
// e o resto do checkout continua funcionando. Mostra o motivo técnico para facilitar o diagnóstico.
class MapaErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { erro: null, tentativa: 0 };
    }

    static getDerivedStateFromError(erro) {
        return { erro };
    }

    componentDidCatch(erro, info) {
        console.error("[Mapa] erro de renderização", erro, info && info.componentStack);
    }

    render() {
        if (this.state.erro) {
            const msg = String((this.state.erro && this.state.erro.message) || this.state.erro);
            return (
                <>
                <div className="mapa-container"><div className="mapa-erro">
                    <p><strong>Não foi possível exibir o mapa.</strong></p>
                    <p>Informe sua localização pelo GPS, endereço, CEP ou link e confirme no botão abaixo.</p>
                    <button
                        type="button"
                        className="btn-checkout"
                        onClick={() => this.setState(s => ({ erro: null, tentativa: s.tentativa + 1 }))}
                    >
                        Tentar de novo
                    </button>
                    <small className="mapa-erro-detalhe">Detalhe técnico: {msg}</small>
                </div></div>
                <button type="button" className="btn-confirmar-pino" onClick={this.props.onConfirmarSemMapa}>
                    {this.props.confirmado ? "✅ Local confirmado" : "📍 Confirmar o local informado"}
                </button>
                </>
            );
        }

        return <div key={this.state.tentativa}>{this.props.children}</div>;
    }
}

// Guarda a instância do Leaflet para o botão de confirmar ler o centro que o cliente está vendo
function CapturarMapa({ mapaRef }) {
    const map = useMap();
    useEffect(() => {
        mapaRef.current = map;
        return () => { mapaRef.current = null; };
    }, [map, mapaRef]);
    return null;
}

function MapaEntrega({ posicao, onSelect, onConfirmar, confirmado }) {
    const [camada, setCamada] = useState("satelite");
    const emSatelite = camada === "satelite";
    const mapaRef = useRef(null);

    function confirmarCentro() {
        if (!mapaRef.current) return;
        const c = mapaRef.current.getCenter();
        onConfirmar(c.lat, c.lng);
    }

    return (
        <>
            <div className={`mapa-container ${confirmado ? "confirmado" : ""}`}>
                <MapContainer
                    center={posicao || POSICAO_PADRAO}
                    zoom={17}
                    maxZoom={ZOOM_MAXIMO_MAPA}
                    touchZoom="center"
                    scrollWheelZoom="center"
                    doubleClickZoom={false}
                    style={{ height: "100%", width: "100%" }}
                >
                    <CamadasMapa camada={camada} />
                    <CapturarMapa mapaRef={mapaRef} />
                    <CliqueMapa onSelect={onSelect} />
                    <ArrastarMapaParaEscolher onSelect={onSelect} />
                    <MapRefresher center={posicao} />
                </MapContainer>

                <button
                    type="button"
                    className="mapa-btn-camada"
                    onClick={() => setCamada(emSatelite ? "mapa" : "satelite")}
                    aria-label={emSatelite ? "Ver mapa de ruas" : "Ver em satélite"}
                >
                    {emSatelite ? "🗺️ Mapa de Ruas" : "🛰️ Satélite"}
                </button>

                <div className="mapa-pino-central" aria-hidden="true">
                    <img src={icon} alt="" draggable="false" />
                </div>

                {!confirmado && (
                    <div className="mapa-dica">Arraste o mapa até o pino ficar no portão da casa ou na porteira do sítio</div>
                )}
            </div>

            <button
                type="button"
                className={`btn-confirmar-pino ${confirmado ? "confirmado" : ""}`}
                onClick={confirmarCentro}
            >
                {confirmado ? "✅ Ponto confirmado" : "📍 Confirmar este ponto no mapa"}
            </button>
        </>
    );
}

function ModalSucesso({ onClose }) {
    return (
        <div className="modal-sucesso" onClick={onClose}>
            <div className="modal-box" onClick={e => e.stopPropagation()}>
                <span className="check">OK</span>
                <h3>Pedido Enviado!</h3>
                <p>Em breve o restaurante começará a preparar!</p>
                <button className="btn-checkout" style={{ marginTop: 18 }} onClick={onClose}>
                    Ver meus pedidos
                </button>
            </div>
        </div>
    );
}

// Brinde e progresso de fidelidade (componente próprio: o cronômetro não re-renderiza o checkout)
function BrindeResumo({ fone, subtotal }) {
    const [brinde, setBrinde] = useState(null);
    const [resta, setResta] = useState(0);

    useEffect(() => {
        const slug = localStorage.getItem("slug");
        const token = localStorage.getItem(`brinde:${slug}`) || undefined;
        const foneCompleto = String(fone || "").replace(/\D/g, "").length >= 10;
        if (!slug || (!token && !foneCompleto)) return;
        let ativo = true;
        // espera o cliente terminar de digitar o telefone
        const espera = setTimeout(() => {
            api.get(`/cardapio_digital/${slug}/brinde`, { params: { token, fone } })
                .then(({ data }) => {
                    if (!ativo) return;
                    setBrinde(data);
                    setResta(data.segundos || 0);
                })
                .catch(() => { });
        }, 600);
        return () => { ativo = false; clearTimeout(espera); };
    }, [fone]);

    useEffect(() => {
        if (resta <= 0) return;
        const t = setTimeout(() => setResta(r => r - 1), 1000);
        return () => clearTimeout(t);
    }, [resta]);

    if (!brinde) return null;

    const dinheiro = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const { feitos, faltam, meta, fase } = brinde;
    const placar = feitos != null && (
        <div className="brinde-box">
            <div className="brinde-linha">
                <span>Seus pedidos pelo Cardápio Digital</span>
                <span>{feitos}/{meta}</span>
            </div>
            <div
                className="brinde-barra"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={meta}
                aria-valuenow={feitos}
            >
                <div style={{ width: `${(feitos / meta) * 100}%` }} />
            </div>
            <small>
                {faltam > 0
                    ? `Você já fez ${feitos} de ${meta} pedidos pelo Cardápio Digital — faltam ${faltam} para o próximo presente!`
                    : `Você completou ${meta} pedidos pelo Cardápio Digital e já tem direito ao presente!`}
                {fase === "boas_vindas" && " Seus 3 primeiros pedidos também têm presente de boas-vindas."}
            </small>
        </div>
    );

    if (brinde.motivo === "telefone") {
        return (
            <>
                <div className="brinde-box aviso">O brinde vale só para o mesmo WhatsApp que recebeu o link.</div>
                {placar}
            </>
        );
    }

    if (brinde.valido && resta > 0) {
        const falta = Math.max(0, Number(brinde.minimo) - Number(subtotal));
        const liberado = falta < 0.01;
        const progresso = brinde.minimo > 0 ? Math.min(100, (Number(subtotal) / brinde.minimo) * 100) : 100;
        const relogio = `${Math.floor(resta / 60)}:${String(resta % 60).padStart(2, "0")}`;
        return (
            <>
                <div className={`brinde-box ${liberado ? "" : "aviso"}`}>
                    <div className="brinde-linha">
                        <span>🎁 1x {brinde.nome}</span>
                        <span><s>{dinheiro(brinde.preco)}</s> <strong>{liberado ? "Grátis" : ""}</strong></span>
                    </div>
                    <div className="brinde-barra"><div style={{ width: `${progresso}%` }} /></div>
                    <small>
                        {liberado
                            ? "Brinde garantido!"
                            : `Gaste ${dinheiro(brinde.minimo)} em produtos: faltam ${dinheiro(falta)} para ganhar.`} Finalize em {relogio}.
                    </small>
                </div>
                {placar}
            </>
        );
    }

    return placar || null;
}

const MSG_CONFIRMAR_PINO = "Olhe o mapa de satélite, arraste até o pino ficar na frente da sua casa ou porteira e toque em \"📍 Confirmar este ponto no mapa\".";

const OFERTA_OBS = "OFERTA 20% OFF";

// Oferta na sacola (order bump). Se a rota falhar, simplesmente não aparece.
function OfertaSacola({ idEstabelecimento, nome, fone, cartItems, subtotal, disabled, onAdicionar }) {
    const [oferta, setOferta] = useState(null);

    useEffect(() => {
        setOferta(null);
        if (!idEstabelecimento || !cartItems.length) return undefined;
        let ativo = true;
        const slug = localStorage.getItem("slug");

        api.post("/pedidos/oferta-sacola", {
            id_estabelecimento: idEstabelecimento,
            telefone: fone,
            nome_cliente: nome,
            subtotal,
            brinde_token: localStorage.getItem(`brinde:${slug}`) || undefined,
            itens_carrinho: cartItems.map(i => ({
                id_produto: i.id_produto ?? i.id,
                qtd: Number(i.qtd ?? 1),
                oferta: i.oferta
            }))
        })
            .then(({ data }) => { if (ativo) setOferta(data?.tipo_oferta ? data : null); })
            .catch(() => { });

        return () => { ativo = false; };
    }, [idEstabelecimento, nome, fone, cartItems, subtotal]);

    if (!oferta) return null;
    const comDesconto = oferta.tipo_oferta === "DESCONTO_20";

    if (!comDesconto) {
        return (
            <div className="oferta-box">
                <p>
                    ⚡ Gaste <strong>{fmt(oferta.meta)}</strong> e ganhe seu brinde. Faltam <strong>{fmt(oferta.falta_valor)}</strong>, que tal um destes?
                </p>
                {(oferta.sugestoes || []).map(s => (
                    <button
                        key={s.id_produto}
                        type="button"
                        className="oferta-btn"
                        style={{ marginTop: 8 }}
                        disabled={disabled}
                        onClick={() => {
                            setOferta(null);
                            onAdicionar({
                                ...oferta, ...s,
                                tipo_oferta: s.oferta || oferta.tipo_oferta,
                                preco_original: s.preco,
                                preco_final: s.preco_final
                            });
                        }}
                    >
                        + {s.nome} · {fmt(s.preco_final)}
                        {s.oferta && <> <s style={{ opacity: 0.7 }}>{fmt(s.preco)}</s> (10% OFF)</>}
                        {s.fecha ? " · libera o brinde" : ""}
                    </button>
                ))}
            </div>
        );
    }

    return (
        <div className="oferta-box desconto">
            <p>
                🔥 Oferta exclusiva pra você! Adicione <strong>{oferta.nome}</strong> com <strong>20% OFF</strong> (de <s>{fmt(oferta.preco_original)}</s> por <strong>{fmt(oferta.preco_final)}</strong>)
            </p>
            <button
                type="button"
                className="oferta-btn"
                disabled={disabled}
                onClick={() => { setOferta(null); onAdicionar(oferta); }}
            >
                + Adicionar com 20% OFF
            </button>
        </div>
    );
}

// Endereços salvos: cartões no topo da etapa de entrega
function EnderecosSalvos({ lista, selecionado, onSelecionar, onLiberar, onNovo }) {
    const [aberto, setAberto] = useState(null); // cartão protegido aguardando o número
    const [numeroConf, setNumeroConf] = useState("");
    const [erro, setErro] = useState("");
    const [conferindo, setConferindo] = useState(false);

    async function conferir(id) {
        if (conferindo || !numeroConf.trim()) return;
        setConferindo(true);
        setErro("");
        const msg = await onLiberar(id, numeroConf);
        setConferindo(false);
        if (msg) setErro(msg);
    }

    return (
        <section className="end-salvos" aria-label="Seus endereços salvos">
            <h4 className="end-salvos-titulo">📍 Seus endereços salvos</h4>

            {lista.map(item => (
                <div key={item.id_endereco} className={`end-card ${selecionado === item.id_endereco ? "ativo" : ""}`}>
                    <button
                        type="button"
                        className="end-card-btn"
                        onClick={() => {
                            if (!item.protegido) return onSelecionar(item);
                            setAberto(item.id_endereco);
                            setNumeroConf("");
                            setErro("");
                        }}
                    >
                        <strong>{item.endereco || "Local marcado no mapa"}{!item.protegido && item.numero ? `, ${item.numero}` : ""}</strong>
                        <span>{[item.bairro, item.cidade && `${item.cidade}/${item.uf}`].filter(Boolean).join(" - ")}</span>
                        {item.referencia && <span>Ref: {item.referencia}</span>}
                    </button>

                    {item.protegido && aberto === item.id_endereco && (
                        <div className="end-card-confirmar">
                            <label htmlFor={`end-num-${item.id_endereco}`}>Para sua segurança, digite o número da casa</label>
                            <div>
                                <input
                                    id={`end-num-${item.id_endereco}`}
                                    inputMode="numeric"
                                    value={numeroConf}
                                    onChange={e => setNumeroConf(e.target.value)}
                                    onKeyDown={e => { if (e.key === "Enter") conferir(item.id_endereco); }}
                                    autoFocus
                                />
                                <button type="button" onClick={() => conferir(item.id_endereco)} disabled={conferindo}>
                                    {conferindo ? "Conferindo..." : "Usar"}
                                </button>
                            </div>
                            {erro && <p className="campo-dica-erro" role="alert">{erro}</p>}
                        </div>
                    )}
                </div>
            ))}

            <button type="button" className="end-novo-btn" onClick={onNovo}>
                Usar outro endereço / novo local
            </button>
        </section>
    );
}

function CheckoutInterno() {
    const { cartItems, totalCart, setCartItems, setTotalCart, AddItemCart } = useContext(CartContext);
    const navigate = useNavigate();

    const [msgAlert, setMsgAlert] = useState("");
    const [showAlert, setShowAlert] = useState(false);
    const [tipoAlert, setTipoAlert] = useState("erro");
    const [showSucesso, setShowSucesso] = useState(false);
    const [enviando, setEnviando] = useState(false);
    const [pedidoBloqueado, setPedidoBloqueado] = useState(false);
    // Quando true, fechar o alerta leva o cliente de volta para a Home do cardápio
    const voltarHomeAoFecharAlertaRef = useRef(false);

    // Trava SÍNCRONA contra duplo clique
    const envioEmAndamentoRef = useRef(false);
    // Chave de idempotência
    const idempotencyKeyRef = useRef(null);
    const [step, setStep] = useState(1);

    // Já existia um Pix pendente ao abrir a tela? (evita piscar a tela de sacola vazia na restauração)
    const [pixPendenteNaEntrada] = useState(() => !!lerPixPendente());

    const [configFrete, setConfigFrete] = useState({
        latOrigem: null,
        lngOrigem: null,
        taxaBase: 0,
        precoKm: 1
    });

    const [configCarregada, setConfigCarregada] = useState(false);
    const [idEstabelecimento, setIdEstabelecimento] = useState(null);

    const [somenteRetirada, setSomenteRetirada] = useState(false);

    // Nome e telefone ficam salvos (com fallback para navegadores antigos) para o próximo pedido
    const [nome, setNome] = useState(() => lerPerfilCliente().nome);
    const [fone, setFone] = useState(() => lerPerfilCliente().fone);

    useEffect(() => {
        salvarPerfilCliente({ nome, fone });
    }, [nome, fone]);

    // true quando o cliente digitou o endereço na conferência: ajustar o pino não apaga o que ele escreveu
    const enderecoDigitadoRef = useRef(false);
    // true quando o cliente posicionou o pino à mão: o texto digitado não tira o pino do lugar
    const pinoAjustadoRef = useRef(false);
    const [cancelandoPix, setCancelandoPix] = useState(false);
    // Dados do pedido Pix atual (fallback quando o localStorage expira / é limpo)
    const pedidoPixRef = useRef({ idPedido: null, sessionId: null, slug: null });

    const [tipoEntrega, setTipoEntrega] = useState(null);

    const [entregaEtapa, setEntregaEtapa] = useState("metodo");
    const [metodoEntrega, setMetodoEntrega] = useState("endereco");
    const [enderecoConfirmado, setEnderecoConfirmado] = useState(false);

    const [pinoConfirmado, setPinoConfirmado] = useState(false);


    const [posicao, setPosicao] = useState(null);
    const [frete, setFrete] = useState(0);
    // Frete calculado pelo backend (/cardapio_digital/:slug/frete)
    const [freteCalculado, setFreteCalculado] = useState(false);
    const [calculandoFrete, setCalculandoFrete] = useState(false);
    const [freteInfo, setFreteInfo] = useState(null); // { origem, zona, distancia_km }
    const freteReqRef = useRef(0); // ignora respostas antigas se o pino for arrastado várias vezes
    const [localizandoTexto, setLocalizandoTexto] = useState(false); // buscando o endereço digitado para mover o pino
    const [avisoEnderecoPino, setAvisoEnderecoPino] = useState("");
    const geoTextoTimerRef = useRef(null);
    const geoTextoReqRef = useRef(0);
    const sugestoesReqRef = useRef(0); // ignora sugestões antigas enquanto o cliente digita

    const [cep, setCep] = useState("");
    const [cepStatus, setCepStatus] = useState("");
    const [locInput, setLocInput] = useState("");
    const [locStatus, setLocStatus] = useState("");
    const [obtendoGps, setObtendoGps] = useState(false);
    const gpsEmAndamentoRef = useRef(false);

    const [enderecoBusca, setEnderecoBusca] = useState("");
    const [sugestoesEndereco, setSugestoesEndereco] = useState([]);
    const [buscandoSugestoes, setBuscandoSugestoes] = useState(false);
    const [mostrarSugestoes, setMostrarSugestoes] = useState(false);
    const debounceRef = useRef(null);

    const [endereco, setEndereco] = useState("");
    const [numero, setNumero] = useState("");
    const [complemento, setComplemento] = useState("");
    const [bairro, setBairro] = useState("");
    const [cidade, setCidade] = useState("");
    const [uf, setUf] = useState("");
    const [referencia, setReferencia] = useState("");

    const [pagamento, setPagamento] = useState("pix");
    const [tipoCartao, setTipoCartao] = useState("");
    const [dinheiro, setDinheiro] = useState("");

    // Estados do Mercado Pago (PIX)
    const [pixGerado, setPixGerado] = useState(false);
    const [pixQrCodeBase64, setPixQrCodeBase64] = useState("");
    const [pixCopiaECola, setPixCopiaECola] = useState("");
    const [mpPaymentId, setMpPaymentId] = useState(null);
    const [copiado, setCopiado] = useState(false);

    // A notificação do Pix é criada pelo SERVIDOR (webhook ou GET /pix/status) ao aprovar o pagamento.
    // Aqui só controlamos a trava para finalizar a tela uma única vez.
    const pixConfirmadoRef = useRef(false);

    const mapaPreviewRef = useRef(null);
    const detalhesRef = useRef(null);

    // Entregador (motoboy) online — exibido na revisão do pedido de entrega
    const [motoboy, setMotoboy] = useState(null); // { primeiro_nome, telefone }

    useEffect(() => {
        if (step !== 4 || tipoEntrega !== "entrega") return;

        const slugAtual = localStorage.getItem("slug");
        if (!slugAtual) return;

        let ativo = true;

        api.get(`/cardapio_digital/${slugAtual}/motoboy-ativo`)
            .then(res => {
                if (!ativo) return;
                const d = res.data || {};
                setMotoboy(d.online && d.telefone ? d : null);
            })
            .catch(() => {
                if (ativo) setMotoboy(null);
            });

        return () => { ativo = false; };
    }, [step, tipoEntrega]);

    useEffect(() => {
        async function carregarConfiguracoesLoja() {
            try {
                const slugAtual = localStorage.getItem("slug");

                if (!slugAtual) {
                    setConfigCarregada(true);
                    return;
                }

                const res = await api.get(`/estabelecimentos/${slugAtual}`);
                const dadosLoja = res.data || {};

                setIdEstabelecimento(dadosLoja.id_estabelecimento || null);

                const latOrigem = parseCoord(dadosLoja.latitude);
                const lngOrigem = parseCoord(dadosLoja.longitude);
                const taxaBase = parseCoord(dadosLoja.taxa_base) || 0;
                const precoKmBanco = parseCoord(dadosLoja.preco_km) || 0;
                const precoKm = precoKmBanco > 0 ? precoKmBanco : 1;

                setConfigFrete({
                    latOrigem,
                    lngOrigem,
                    taxaBase,
                    precoKm
                });

                const semNenhumaConfigDeEntrega =
                    latOrigem === null &&
                    lngOrigem === null &&
                    taxaBase <= 0 &&
                    precoKmBanco <= 0;

                if (semNenhumaConfigDeEntrega) {
                    setSomenteRetirada(true);
                    setTipoEntrega("retirada");
                }

                if (latOrigem !== null && lngOrigem !== null) {
                    setPosicao([latOrigem, lngOrigem]);
                }

                // O frete só é calculado (pelo backend) depois que o cliente confirmar a localização.
            } catch (err) {
                console.error("Erro ao carregar configurações de entrega", err);
            } finally {
                setConfigCarregada(true);
            }
        }

        carregarConfiguracoesLoja();
    }, []);

    // Refs de apoio ao monitoramento do Pix
    const verificandoDesdeRef = useRef(0);
    const ultimoRetornoRef = useRef(0);
    const redirectTimerRef = useRef(null);

    // Restaura um Pix pendente se a página foi recarregada / descartada no celular
    useEffect(() => {
        const pendente = lerPixPendente();
        if (!pendente) return;

        const slugAtual = localStorage.getItem("slug");
        if (pendente.slug && slugAtual && pendente.slug !== slugAtual) return;

        pedidoPixRef.current = {
            idPedido: pendente.idPedido || null,
            sessionId: pendente.sessionId || localStorage.getItem("session_id") || null,
            slug: pendente.slug || slugAtual || null
        };

        pixConfirmadoRef.current = false;
        envioEmAndamentoRef.current = true;

        setPagamento("pix");
        setPixQrCodeBase64(pendente.qrBase64 || "");
        setPixCopiaECola(pendente.copiaECola || "");
        setMpPaymentId(pendente.mpPaymentId);
        setPedidoBloqueado(true);
        setPixGerado(true);
        setStep(4);
    }, []);

    // Limpa o timer de redirecionamento ao sair da tela
    useEffect(() => {
        return () => {
            if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
        };
    }, []);

    // Pix aprovado: limpa sacola e leva pro histórico (uma única vez).
    // A notificação do estabelecimento já foi criada pelo servidor quando o GET /pix/status
    // (ou o webhook do Mercado Pago) confirmou o pagamento; o front não envia mais nada.
    const finalizarPixAprovado = useCallback(() => {
        // trava síncrona: várias verificações podem voltar juntas
        if (pixConfirmadoRef.current) return;
        pixConfirmadoRef.current = true;

        limparPixPendente();
        setCartItems([]);
        setTotalCart(0);
        setShowSucesso(true);

        if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = setTimeout(() => {
            navigate("/historico", { replace: true });
        }, 2500);
    }, [navigate, setCartItems, setTotalCart]);

    // Consulta o status do Pix. force=true ignora a trava de "consulta em andamento"
    // (no celular uma requisição pode ficar pendurada quando o navegador vai pra segundo plano).
    const verificarPix = useCallback(async (force = false) => {
        if (!mpPaymentId || pixConfirmadoRef.current) return;

        const agora = Date.now();
        if (!force && agora - verificandoDesdeRef.current < 4000) return;
        verificandoDesdeRef.current = agora;

        try {
            const res = await api.get(`/pix/status/${mpPaymentId}`, {
                timeout: 10000,
                params: { _t: agora }
            });

            // `pago` só vem true depois que o servidor atualizou o pedido E garantiu a notificação
            if (res.data?.pago) {
                finalizarPixAprovado();
            }
        } catch (err) {
            console.error("Erro ao verificar status do Pix:", err);
        } finally {
            verificandoDesdeRef.current = 0;
        }
    }, [mpPaymentId, finalizarPixAprovado]);

    // Polling a cada 3s + verificação imediata quando o cliente volta do app do banco
    useEffect(() => {
        if (!pixGerado || !mpPaymentId) return;

        const timers = [];

        verificarPix(true);
        const interval = setInterval(() => verificarPix(false), 3000);

        const aoVoltar = () => {
            if (document.visibilityState === "hidden") return;

            // visibilitychange + focus + pageshow costumam disparar juntos
            const agora = Date.now();
            if (agora - ultimoRetornoRef.current < 800) return;
            ultimoRetornoRef.current = agora;

            verificarPix(true);
            // a rede do celular pode demorar a voltar: reforça algumas tentativas
            timers.push(setTimeout(() => verificarPix(true), 1500));
            timers.push(setTimeout(() => verificarPix(true), 4000));
        };

        document.addEventListener("visibilitychange", aoVoltar);
        window.addEventListener("focus", aoVoltar);
        window.addEventListener("pageshow", aoVoltar);
        window.addEventListener("online", aoVoltar);

        return () => {
            clearInterval(interval);
            timers.forEach(clearTimeout);
            document.removeEventListener("visibilitychange", aoVoltar);
            window.removeEventListener("focus", aoVoltar);
            window.removeEventListener("pageshow", aoVoltar);
            window.removeEventListener("online", aoVoltar);
        };
    }, [pixGerado, mpPaymentId, verificarPix]);

    // Mantém o servidor (Render) acordado enquanto o cliente está no checkout
    useEffect(() => {
        const ping = () => {
            if (document.visibilityState === "hidden") return;
            api.get("/ping", { timeout: 15000 }).catch(() => {});
        };
        ping();
        const t = setInterval(ping, 4 * 60 * 1000);
        return () => clearInterval(t);
    }, []);

    const alerta = (msg, tipo = "erro") => {
        setMsgAlert(msg);
        setTipoAlert(tipo);
        setShowAlert(true);
    };

    function limparFrete() {
        freteReqRef.current += 1; // invalida qualquer consulta em andamento
        setFrete(0);
        setFreteCalculado(false);
        setFreteInfo(null);
        setCalculandoFrete(false);
    }

    // Consulta o frete no backend (motoboy/zonas/regra do estabelecimento).
    async function calcularFreteBackend(lat, lng) {
        const slugAtual = localStorage.getItem("slug");
        const reqId = ++freteReqRef.current;

        setFreteCalculado(false);
        setFreteInfo(null);

        if (!slugAtual) {
            setCalculandoFrete(false);
            return false;
        }

        setCalculandoFrete(true);

        try {
            const res = await api.get(`/cardapio_digital/${slugAtual}/frete`, {
                params: { lat, lng }
            });

            if (reqId !== freteReqRef.current) return false;

            const valor = Number(res.data?.valor);

            if (!Number.isFinite(valor) || valor < 0) {
                throw new Error("Resposta de frete inválida");
            }

            const distancia = Number(res.data?.distancia_km);

            setFrete(valor);
            setFreteInfo({
                origem: res.data?.origem || null,
                zona: res.data?.zona || null,
                distancia_km: Number.isFinite(distancia) ? distancia : null
            });
            setFreteCalculado(true);
            return true;
        } catch (err) {
            if (reqId !== freteReqRef.current) return false;

            console.error("Erro ao calcular frete", err?.response?.data || err);
            setFrete(0);
            setFreteInfo(null);
            setFreteCalculado(false);
            return false;
        } finally {
            if (reqId === freteReqRef.current) setCalculandoFrete(false);
        }
    }

    // Quando o cliente EDITA rua/bairro/cidade/UF na conferência, o pino precisa acompanhar o texto.
    // Invalida o frete na hora (bloqueia o pedido) e, depois de uma pausa na digitação,
    // busca as coordenadas do endereço digitado, move o pino e recalcula o frete no servidor.
    function agendarLocalizarPeloTexto(novo = {}) {
        const rua = (novo.endereco ?? endereco).trim();
        const bai = (novo.bairro ?? bairro).trim();
        const cid = (novo.cidade ?? cidade).trim();
        const est = (novo.uf ?? uf).trim();

        enderecoDigitadoRef.current = true;

        // Pino posicionado à mão ou confirmado vale mais que o texto: não sai do lugar e o frete se mantém
        if (pinoConfirmado || pinoAjustadoRef.current) return;

        limparFrete();
        setAvisoEnderecoPino("");

        if (geoTextoTimerRef.current) clearTimeout(geoTextoTimerRef.current);
        const reqId = ++geoTextoReqRef.current;

        if (!cid || est.length < 2) {
            setLocalizandoTexto(false);
            return;
        }

        setLocalizandoTexto(true);
        geoTextoTimerRef.current = setTimeout(async () => {
            const tentativas = [
                [rua !== ENDERECO_RURAL_PADRAO ? rua : "", bai, cid, est, "Brasil"],
                [cid, est, "Brasil"]
            ];

            let achou = null;
            try {
                for (const partes of tentativas) {
                    const q = partes.filter(Boolean).join(", ");
                    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&q=${encodeURIComponent(q)}`);
                    const lista = await r.json();
                    if (reqId !== geoTextoReqRef.current) return; // digitou de novo, descarta
                    if (Array.isArray(lista) && lista.length > 0) {
                        achou = { lat: parseFloat(lista[0].lat), lng: parseFloat(lista[0].lon) };
                        break;
                    }
                }
            } catch (e) {
                console.error("Erro ao localizar endereço digitado", e);
            }

            if (reqId !== geoTextoReqRef.current) return;
            setLocalizandoTexto(false);

            if (achou && Number.isFinite(achou.lat) && Number.isFinite(achou.lng)) {
                setPosicao([achou.lat, achou.lng]);
                setPinoConfirmado(false);
                await calcularFreteBackend(achou.lat, achou.lng); // NÃO refaz o reverse geocode (não sobrescreve o que ele digitou)
            } else {
                setPinoConfirmado(false);
                setAvisoEnderecoPino("Não encontramos esse endereço no mapa. Confira a cidade ou arraste o mapa até o local da entrega.");
            }

        }, 900);
    }

    function rolarParaMapa(ref, block = "center") {
        setTimeout(() => {
            ref.current?.scrollIntoView({
                behavior: "smooth",
                block
            });
        }, 150);
    }

    // ===== Endereços salvos =====
    const [enderecosSalvos, setEnderecosSalvos] = useState([]);
    const [enderecoSalvoId, setEnderecoSalvoId] = useState(null);
    const [usandoNovoEndereco, setUsandoNovoEndereco] = useState(false);
    const [buscandoSalvos, setBuscandoSalvos] = useState(false);
    const enderecoSalvoRef = useRef(null); // id em uso (leitura síncrona)
    const salvosFoneRef = useRef("");      // telefone da última consulta bem-sucedida
    const confirmadoRef = useRef(false);
    confirmadoRef.current = enderecoConfirmado;

    function limparCamposEndereco() {
        enderecoSalvoRef.current = null;
        setEnderecoSalvoId(null);
        enderecoDigitadoRef.current = false;
        pinoAjustadoRef.current = false;
        setEndereco(""); setNumero(""); setComplemento(""); setBairro("");
        setCidade(""); setUf(""); setReferencia(""); setEnderecoBusca("");
        setEnderecoConfirmado(false);
        setPinoConfirmado(false);
        setEntregaEtapa("metodo");
        limparFrete();
        const { latOrigem, lngOrigem } = configFrete;
        setPosicao(latOrigem !== null && lngOrigem !== null ? [latOrigem, lngOrigem] : null);
    }

    useEffect(() => {
        if (step !== 2 || tipoEntrega !== "entrega") return;

        const digitos = fone.replace(/\D/g, "");
        const slugAtual = localStorage.getItem("slug");
        if (!slugAtual || digitos === salvosFoneRef.current) return;

        // trocou o telefone (aparelho compartilhado): não deixa o endereço do anterior na tela
        if (enderecoSalvoRef.current) limparCamposEndereco();
        setEnderecosSalvos([]);
        // quem já tinha marcado um local continua nele
        setUsandoNovoEndereco(confirmadoRef.current);

        if (digitos.length < 10) return;

        let ativo = true;
        setBuscandoSalvos(true);
        api.get(`/cardapio_digital/${slugAtual}/enderecos-cliente`, {
            params: { fone: digitos, session_id: localStorage.getItem("session_id") || undefined },
            timeout: 55000
        })
            .then(({ data }) => {
                if (!ativo) return;
                salvosFoneRef.current = digitos;
                setEnderecosSalvos(Array.isArray(data) ? data : []);
            })
            .catch(err => console.error("Erro ao buscar endereços salvos", err?.response?.data || err))
            .finally(() => { if (ativo) setBuscandoSalvos(false); });

        return () => { ativo = false; setBuscandoSalvos(false); };
    }, [step, tipoEntrega, fone]);

    // Endereços importados do histórico podem vir sem cidade/UF: completa pelo pino
    async function completarPeloPino(lat, lng, id) {
        try {
            const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=pt-BR`);
            const addr = (await r.json())?.address;
            if (!addr || enderecoSalvoRef.current !== id) return;
            setBairro(prev => prev || addr.suburb || addr.neighbourhood || "");
            setCidade(prev => prev || addr.city || addr.town || addr.village || "");
            setUf(prev => prev || estadoParaUf(addr));
        } catch (e) {
            console.error("Erro ao completar o endereço salvo", e);
        }
    }

    function usarEnderecoSalvo(item) {
        const lat = Number(item.latitude);
        const lng = Number(item.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        cancelarBuscaPorTexto();
        enderecoSalvoRef.current = item.id_endereco;
        setEnderecoSalvoId(item.id_endereco);
        // o pino salvo manda: editar o texto não tira o pino do lugar, e ajustar o pino não apaga o texto
        enderecoDigitadoRef.current = true;
        pinoAjustadoRef.current = true;

        setEndereco(item.endereco || ENDERECO_RURAL_PADRAO);
        setNumero(item.numero || "");
        setComplemento("");
        setBairro(item.bairro || "");
        setCidade(item.cidade || "");
        setUf(item.uf || "");
        setReferencia(item.referencia || "");
        setPosicao([lat, lng]);
        setMetodoEntrega("mapa");
        setEnderecoConfirmado(true);
        setPinoConfirmado(true);
        setEntregaEtapa("detalhes");
        calcularFreteBackend(lat, lng); // frete sempre calculado no servidor

        if (!item.cidade || !item.uf) completarPeloPino(lat, lng, item.id_endereco);
        rolarParaMapa(detalhesRef, "start");
    }

    // Devolve a mensagem de erro, ou "" quando liberou
    async function liberarEnderecoSalvo(id, numeroDigitado) {
        try {
            const slugAtual = localStorage.getItem("slug");
            const { data } = await api.post(`/cardapio_digital/${slugAtual}/enderecos-cliente/liberar`, {
                fone: fone.replace(/\D/g, ""),
                id_endereco: id,
                numero: numeroDigitado
            });
            setEnderecosSalvos(lista => lista.map(e => (e.id_endereco === id ? data : e)));
            usarEnderecoSalvo(data);
            return "";
        } catch (err) {
            return err?.response?.data?.error || "Não foi possível confirmar agora. Tente de novo.";
        }
    }

    function usarOutroEndereco() {
        limparCamposEndereco();
        setMetodoEntrega("endereco");
        setUsandoNovoEndereco(true);
    }

    const mostrarSalvos = enderecosSalvos.length > 0 && !usandoNovoEndereco;

    // preferido: valores vindos da sugestão escolhida (têm prioridade quando existem)
    // Nunca lança exceção: qualquer falha (rede, resposta estranha do Nominatim, mapa) é tratada aqui dentro.
    async function aplicarCoordenadas(latEntrada, lngEntrada, origem = "mapa", preferido = {}) {
        const lat = Number(latEntrada);
        const lng = Number(lngEntrada);

        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            console.error("Coordenadas inválidas em aplicarCoordenadas", latEntrada, lngEntrada);
            alerta("Não foi possível identificar esse local. Digite seu endereço ou CEP, ou arraste o mapa até a sua casa.");
            return false;
        }

        const pref = preferido && typeof preferido === "object" ? preferido : {};

        try {
            // Bloqueia se o pino ficou exatamente em cima da loja
            const latLoja = Number(configFrete?.latOrigem);
            const lngLoja = Number(configFrete?.lngOrigem);
            if (configFrete?.latOrigem !== null && configFrete?.lngOrigem !== null
                && Number.isFinite(latLoja) && Number.isFinite(lngLoja)) {
                const dLat = (lat - latLoja) * 111320;
                const dLng = (lng - lngLoja) * 111320 * Math.cos(lat * Math.PI / 180);
                const distLoja = Math.sqrt(dLat * dLat + dLng * dLng);
                if (distLoja < 25) {
                    setPinoConfirmado(false);
                    setEnderecoConfirmado(false);
                    limparFrete();
                    alerta("O pino ainda está no endereço da loja. Arraste o mapa até o local da sua entrega.");
                    return false;
                }
            }

            // GPS, busca, CEP ou link: é outro lugar, não herda os dados do endereço salvo
            if (origem !== "drag" && origem !== "confirmar" && enderecoSalvoRef.current) {
                enderecoSalvoRef.current = null;
                setEnderecoSalvoId(null);
                setNumero(""); setComplemento(""); setReferencia("");
            }

            setPosicao([lat, lng]);
            setEnderecoConfirmado(true);
            // Só o botão de confirmar ("confirmar") confirma o pino.
            // Arrastar/tocar no mapa, GPS, endereço, CEP e link apenas posicionam.
            const ajusteManual = origem === "drag" || origem === "confirmar";
            setPinoConfirmado(origem === "confirmar");
            pinoAjustadoRef.current = ajusteManual;
            if (!ajusteManual) enderecoDigitadoRef.current = false;
            const manterTexto = enderecoDigitadoRef.current;

            // dispara o cálculo do frete no backend sem travar o reverse geocode
            // (calcularFreteBackend já trata os próprios erros; o catch abaixo é só garantia)
            Promise.resolve(calcularFreteBackend(lat, lng)).catch(err => console.error("Erro ao calcular frete", err));

            // Reverse geocode (Nominatim). Se falhar, segue com o que já existe na tela.
            const controle = typeof AbortController !== "undefined" ? new AbortController() : null;
            const limite = setTimeout(() => { try { controle && controle.abort(); } catch (e) { /* ignora */ } }, 8000);

            try {
                const res = await fetch(
                    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=pt-BR`,
                    controle ? { signal: controle.signal } : undefined
                );
                if (!res.ok) throw new Error(`Nominatim respondeu ${res.status}`);

                const data = await res.json();
                const addr = data && typeof data === "object" && data.address && typeof data.address === "object"
                    ? data.address
                    : null;

                if (addr) {
                    const txt = (v) => (typeof v === "string" ? v.trim() : "");
                    const ruaGeo = txt(addr.road) || txt(addr.pedestrian);
                    const bairroGeo = txt(addr.suburb) || txt(addr.neighbourhood);
                    const cidadeGeo = txt(addr.city) || txt(addr.town) || txt(addr.village);
                    let ufGeo = "";
                    try { ufGeo = estadoParaUf(addr); } catch (e) { ufGeo = ""; }

                    setEndereco(prev => (manterTexto && prev) || ruaGeo || pref.endereco || prev);
                    setBairro(prev => (manterTexto && prev) || pref.bairro || bairroGeo || prev);
                    setCidade(prev => (manterTexto && prev) || cidadeGeo || pref.cidade || prev);
                    setUf(prev => (manterTexto && prev) || ufGeo || pref.uf || prev);
                }
            } catch (e) {
                console.error("Erro reverse geocode", e);
            } finally {
                clearTimeout(limite);
            }

            // Área rural: o Nominatim muitas vezes não devolve rua. Não deixa travar a validação.
            setEndereco(prev => (prev && String(prev).trim() ? prev : ENDERECO_RURAL_PADRAO));

            if (!ajusteManual) {
                rolarParaMapa(mapaPreviewRef);
            }

            return true;
        } catch (e) {
            console.error("Erro em aplicarCoordenadas", e);
            alerta("Não foi possível usar esse local agora. Digite seu endereço ou CEP, ou arraste o mapa até a sua casa.");
            return false;
        }
    }


    // Fallback silencioso: Nominatim, normalizado para o mesmo formato do backend
    async function buscarSugestoesNominatim(texto) {
        const res = await fetch(
            `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=br&limit=5&q=${encodeURIComponent(texto)}`
        );

        const data = await res.json();

        return (Array.isArray(data) ? data : []).map(item => {
            const addr = item.address || {};
            const partes = String(item.display_name || "").split(",").map(p => p.trim());
            const rua = addr.road || addr.pedestrian || partes[0] || "";

            return {
                principal: rua,
                secundario: partes.slice(1).join(", "),
                bairro: addr.suburb || addr.neighbourhood || "",
                cidade: addr.city || addr.town || addr.village || "",
                uf: estadoParaUf(addr),
                label: item.display_name || rua,
                lat: item.lat,
                lng: item.lon
            };
        });
    }

    async function buscarSugestoesEndereco(texto) {
        if (!texto || texto.trim().length < 3) {
            sugestoesReqRef.current += 1;
            setSugestoesEndereco([]);
            return;
        }

        const reqId = ++sugestoesReqRef.current;
        setBuscandoSugestoes(true);

        try {
            let lista = [];

            try {
                const res = await api.get("/geocode/buscar", {
                    params: {
                        q: texto.trim(),
                        lat: configFrete.latOrigem,
                        lng: configFrete.lngOrigem
                    }
                });

                lista = Array.isArray(res.data) ? res.data : [];
            } catch (errBackend) {
                console.error("Erro em /geocode/buscar, usando Nominatim", errBackend?.response?.data || errBackend);
                lista = await buscarSugestoesNominatim(texto.trim());
            }

            if (reqId !== sugestoesReqRef.current) return;
            setSugestoesEndereco(lista);
        } catch (e) {
            if (reqId !== sugestoesReqRef.current) return;
            console.error("Erro ao buscar sugestões de endereço", e);
            setSugestoesEndereco([]);
        } finally {
            if (reqId === sugestoesReqRef.current) setBuscandoSugestoes(false);
        }
    }

    function handleEnderecoBuscaChange(e) {
        const v = e.target.value;
        setEnderecoBusca(v);
        setMostrarSugestoes(true);
        setEnderecoConfirmado(false);

        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => buscarSugestoesEndereco(v), 400);
    }

    async function selecionarSugestaoEndereco(sugestao) {
        const lat = parseFloat(sugestao.lat);
        const lng = parseFloat(sugestao.lng ?? sugestao.lon);

        if (isNaN(lat) || isNaN(lng)) return;

        const ruaSugestao = sugestao.principal || "";
        const bairroSugestao = sugestao.bairro || "";
        const cidadeSugestao = sugestao.cidade || "";
        const ufSugestao = sugestao.uf || "";

        setMetodoEntrega("endereco");
        setEnderecoBusca(sugestao.label || [sugestao.principal, sugestao.secundario].filter(Boolean).join(", "));
        setMostrarSugestoes(false);
        setSugestoesEndereco([]);

        setEndereco(ruaSugestao);
        setBairro(bairroSugestao);
        if (cidadeSugestao) setCidade(cidadeSugestao);
        if (ufSugestao) setUf(ufSugestao);

        await aplicarCoordenadas(lat, lng, "mapa", {
            endereco: ruaSugestao,
            bairro: bairroSugestao,
            cidade: cidadeSugestao,
            uf: ufSugestao
        });
    }

    async function handleCep(e) {
        const v = e.target.value.replace(/\D/g, "");
        setCep(v);
        setCepStatus("");
        setEnderecoConfirmado(false);

        if (v.length < 8) return;

        setCepStatus("buscando");

        try {
            const res = await fetch(`https://viacep.com.br/ws/${v}/json/`);
            const data = await res.json();

            if (data.erro) throw new Error("CEP não encontrado");

            setMetodoEntrega("cep");
            setEndereco(data.logradouro || "");
            setBairro(data.bairro || "");
            setCidade(data.localidade || "");
            setUf(data.uf || "");
            setCepStatus("ok");

            const consulta = [
                data.logradouro,
                data.bairro,
                data.localidade,
                data.uf,
                "Brasil"
            ].filter(Boolean).join(", ");

            const geo = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(consulta)}`);
            const geoData = await geo.json();

            if (geoData.length > 0) {
                await aplicarCoordenadas(parseFloat(geoData[0].lat), parseFloat(geoData[0].lon), "cep");
            } else {
                setEnderecoConfirmado(true);
                setPinoConfirmado(false);
                limparFrete();
            }
        } catch {
            setCepStatus("erro");
        }
    }

    async function handleLocInput(e) {
        const v = e.target.value;
        setLocInput(v);
        setLocStatus("");
        setEnderecoConfirmado(false);

        if (!v.trim()) return;

        const coords = parsearLocalizacao(v);

        if (coords) {
            setMetodoEntrega("link");
            setLocStatus("ok");
            await aplicarCoordenadas(coords.lat, coords.lng);
        } else {
            setLocStatus("erro");
        }
    }

    // o pino manda: descarta busca por texto pendente
    function cancelarBuscaPorTexto() {
        geoTextoReqRef.current += 1;
        if (geoTextoTimerRef.current) clearTimeout(geoTextoTimerRef.current);
        setLocalizandoTexto(false);
        setAvisoEnderecoPino("");
    }

    async function handleMapaManualDrag(lat, lng) {
        cancelarBuscaPorTexto();
        setMetodoEntrega("mapa");
        await aplicarCoordenadas(lat, lng, "drag");
    }

    // Botão "Confirmar este ponto no mapa"
    async function confirmarPino(lat, lng) {
        cancelarBuscaPorTexto();

        // Mapa não saiu do lugar e o frete já está calculado: só confirma, sem refazer consultas
        const mesmoPonto = posicao
            && Math.abs(posicao[0] - lat) < 0.00003
            && Math.abs(posicao[1] - lng) < 0.00003;

        if (mesmoPonto && (freteCalculado || calculandoFrete)) {
            setEnderecoConfirmado(true);
            setPinoConfirmado(true);
            setEndereco(prev => (prev && prev.trim() ? prev : ENDERECO_RURAL_PADRAO));
            return;
        }

        await aplicarCoordenadas(lat, lng, "confirmar");
    }

    // Usado só se o mapa quebrar no aparelho do cliente
    function confirmarSemMapa() {
        if (!enderecoConfirmado || !posicao) {
            alerta("Primeiro informe sua localização pelo GPS, endereço, CEP ou link.");
            return;
        }
        setPinoConfirmado(true);
    }

    function usarMinhaLocalizacaoGPS() {
        if (obtendoGps || gpsEmAndamentoRef.current) return;

        const MSG_MANUAL = "Digite seu endereço ou CEP, ou arraste o mapa até a sua casa.";

        try {
            if (typeof navigator === "undefined" || !navigator.geolocation) {
                alerta("Seu aparelho não permite localização automática. " + MSG_MANUAL);
                return;
            }

            gpsEmAndamentoRef.current = true;
            setObtendoGps(true);
            let finalizado = false;

            const liberar = () => {
                gpsEmAndamentoRef.current = false;
                setObtendoGps(false);
            };

            // Em alguns aparelhos antigos nenhum callback é chamado: o relógio garante que a tela não trava
            const vigia = setTimeout(() => {
                if (finalizado) return;
                finalizado = true;
                liberar();
                alerta("Não conseguimos pegar sua localização a tempo. " + MSG_MANUAL);
            }, 25000);

            const aoSucesso = async (pos) => {
                if (finalizado) return;
                finalizado = true;
                clearTimeout(vigia);

                try {
                    const lat = Number(pos && pos.coords ? pos.coords.latitude : NaN);
                    const lng = Number(pos && pos.coords ? pos.coords.longitude : NaN);

                    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
                        throw new Error("Coordenadas inválidas");
                    }

                    setMetodoEntrega("mapa");
                    setCepStatus("");
                    setLocStatus("");

                    await aplicarCoordenadas(lat, lng, "gps");
                } catch (e) {
                    console.error("Erro ao aplicar GPS", e);
                    alerta("Não foi possível usar a sua localização agora. " + MSG_MANUAL);
                } finally {
                    liberar();
                }
            };

            const aoErrar = (err) => {
                if (finalizado) return;
                finalizado = true;
                clearTimeout(vigia);
                liberar();

                const codigo = err && err.code;

                if (codigo === 1) {
                    alerta("A permissão de localização foi negada. Libere a localização nas configurações do navegador ou " + MSG_MANUAL.charAt(0).toLowerCase() + MSG_MANUAL.slice(1));
                } else if (codigo === 2) {
                    alerta("Não conseguimos detectar sua posição (sinal de GPS ou rede indisponível). " + MSG_MANUAL);
                } else if (codigo === 3) {
                    alerta("A localização demorou demais para responder. " + MSG_MANUAL);
                } else {
                    alerta("Não foi possível obter o GPS agora. " + MSG_MANUAL);
                }
            };

            try {
                // enableHighAccuracy: false => usa rede/Wi-Fi e funciona em aparelhos antigos ou sem GPS preciso
                navigator.geolocation.getCurrentPosition(aoSucesso, aoErrar, {
                    enableHighAccuracy: false,
                    timeout: 20000,
                    maximumAge: 60000
                });
            } catch (e) {
                finalizado = true;
                clearTimeout(vigia);
                liberar();
                console.error("Erro ao chamar geolocation", e);
                alerta("Não foi possível obter o GPS agora. " + MSG_MANUAL);
            }
        } catch (e) {
            gpsEmAndamentoRef.current = false;
            setObtendoGps(false);
            console.error("Erro em usarMinhaLocalizacaoGPS", e);
            alerta("Não foi possível obter o GPS agora. " + MSG_MANUAL);
        }
    }

    function adicionarOferta(oferta) {
        if (envioEmAndamentoRef.current) return;
        const comDesconto = oferta.tipo_oferta === "DESCONTO_20";
        const favorito = oferta.tipo_oferta === "DESCONTO_10";
        AddItemCart({
            id: oferta.id_produto,
            id_produto: oferta.id_produto,
            nome: oferta.nome,
            preco: Number(oferta.preco_final),
            preco_original: Number(oferta.preco_original),
            qtd: 1,
            adicionais: [],
            observacao: comDesconto ? OFERTA_OBS : favorito ? "OFERTA 10% OFF" : "",
            obs_cliente: "",
            oferta: comDesconto || favorito ? oferta.tipo_oferta : undefined,
            oferta_meta: favorito ? Number(oferta.meta) : undefined
        });
    }

    // Se o cliente tirar itens e o restante ficar abaixo de R$ 45, o promocional volta ao preço normal
    useEffect(() => {
        if (envioEmAndamentoRef.current || pedidoBloqueado) return;
        const promo = cartItems.find(i => i.oferta);
        if (!promo) return;

        const soma = (lista) => lista.reduce((acc, i) => acc + Number(i.preco ?? i.valor ?? 0) * Number(i.qtd ?? 1), 0);
        const favorito = promo.oferta === "DESCONTO_10";
        // 20%: R$ 45 em outros itens. 10% no favorito: sacola inteira precisa bater a meta do brinde
        const valido = favorito
            ? Math.round(soma(cartItems) * 100) >= Math.round(Number(promo.oferta_meta || 0) * 100)
            : Math.round(soma(cartItems.filter(i => !i.oferta)) * 100) >= 4500;
        if (valido) return;

        const novos = cartItems.map(i => i.oferta
            ? { ...i, preco: i.preco_original, oferta: undefined, observacao: "" }
            : i);
        setCartItems(novos);
        setTotalCart(soma(novos));
        alerta(favorito
            ? "O desconto de 10% vale só com a sacola no valor do brinde. O item voltou ao preço normal."
            : "O desconto de 20% vale com pelo menos R$ 45,00 em outros itens. O item voltou ao preço normal.");
    }, [cartItems, pedidoBloqueado]);

    function validarStep1() {
        if (!nome.trim()) {
            alerta("Por favor, informe seu nome.");
            return false;
        }

        if (!fone.trim()) {
            alerta("Por favor, informe seu WhatsApp.");
            return false;
        }

        if (!tipoEntrega) {
            alerta("Escolha se o pedido é para entrega ou retirada no local.");
            return false;
        }

        setNome(formatarNomeProprio(nome));
        return true;
    }

    function continuarEntregaMetodo() {
        if (!enderecoConfirmado || !pinoConfirmado) {
            alerta(MSG_CONFIRMAR_PINO);
            rolarParaMapa(mapaPreviewRef);
            return false;
        }

        if (calculandoFrete) {
            alerta("Aguarde um instante, estamos calculando a taxa de entrega.");
            return;
        }

        // frete 0 é válido (ex.: entrega grátis numa zona), desde que o backend tenha confirmado o cálculo
        if (!freteCalculado || !Number.isFinite(frete) || frete < 0) {
            alerta("Não foi possível calcular a entrega. Confira a localização no mapa.");
            return;
        }

        setEntregaEtapa("detalhes");
        rolarParaMapa(detalhesRef, "start");
    }

    function validarStep2() {
        if (tipoEntrega === "retirada") return true;

        if (entregaEtapa === "metodo") {
            continuarEntregaMetodo();
            return false;
        }

        if (!enderecoConfirmado || !pinoConfirmado) {
            alerta(MSG_CONFIRMAR_PINO);
            rolarParaMapa(detalhesRef, "start");
            return false;
        }

        if (localizandoTexto || calculandoFrete) {
            alerta("Aguarde um instante, estamos atualizando a taxa de entrega.");
            return false;
        }

        if (!freteCalculado || !Number.isFinite(frete) || frete < 0 || !posicao) {
            alerta("A taxa de entrega precisa ser recalculada. Confira o endereço e o pino no mapa.");
            return false;
        }

        if (!endereco.trim()) {
            alerta("Informe a rua.");
            return false;
        }

        if (!numero.trim()) {
            alerta("O número da casa é obrigatório.");
            return false;
        }

        if (!bairro.trim()) {
            alerta("Informe o bairro.");
            return false;
        }

        if (!cidade.trim()) {
            alerta("Informe a cidade.");
            return false;
        }

        if (!uf.trim()) {
            alerta("Informe o estado.");
            return false;
        }

        return true;
    }

    function validarStep3() {
        if (!pagamento) {
            alerta("Escolha uma forma de pagamento.");
            return false;
        }

        if (pagamento === "cartao" && !tipoCartao) {
            alerta("Selecione Crédito ou Débito.");
            return false;
        }

        if (pagamento === "dinheiro") {
            if (!dinheiro) {
                alerta("Informe o valor para o troco.");
                return false;
            }

            if (Number(dinheiro) < totalCart + frete) {
                alerta("O valor para troco é menor que o total.");
                return false;
            }
        }

        return true;
    }

    const navigateNext = () => {
        if (step === 1) {
            if (!validarStep1()) return;

            if (tipoEntrega === "retirada") {
                limparFrete();
                setEnderecoConfirmado(true);
                setStep(3);
                return;
            }

            setStep(2);
            return;
        }

        if (step === 2 && !validarStep2()) return;
        if (step === 3 && !validarStep3()) return;

        setStep(s => Math.min(s + 1, 4));
    };

    const navigateBack = () => {
        if (step === 3 && tipoEntrega === "retirada") {
            setStep(1);
            return;
        }

        if (step === 2 && entregaEtapa === "detalhes") {
            setEntregaEtapa("metodo");
            return;
        }

        setStep(s => Math.max(s - 1, 1));
    };

    // Monta o payload da notificação (usado só por Dinheiro / Cartão; o Pix é notificado pelo servidor)
    function montarPayloadNotificacao(enderecoCompleto, idPedido) {
        let formaPagamentoTexto = "PIX";

        if (pagamento === "cartao") {
            formaPagamentoTexto = `Cartao (${tipoCartao === "credito" ? "Credito" : "Debito"})`;
        } else if (pagamento === "dinheiro") {
            formaPagamentoTexto = "Dinheiro";
        }

        const nomeFormatado = formatarNomeProprio(nome);

        const itensResumo = cartItems
            .map(item => {
                const qtd = Number(item.qtd ?? 1);
                const linhasAdic = (item.adicionais || [])
                    .map(a => `   - ${a.nome_formatado ?? a.nome ?? a.nome_item}`)
                    .join("\n");
                return linhasAdic
                    ? `${qtd}x ${item.nome}\n${linhasAdic}`
                    : `${qtd}x ${item.nome}`;
            })
            .join("\n");

        const linhaEndereco = tipoEntrega === "retirada"
            ? "RETIRADA NO LOCAL"
            : `Endereco:\n${enderecoCompleto}`;

        const vlEntregaNotif = tipoEntrega === "retirada" ? 0 : frete;

        const mensagem =
            `NOVO PEDIDO #${idPedido}\n\n` +
            `Cliente: ${nomeFormatado}\n` +
            `WhatsApp: ${fone}\n\n` +
            `Itens:\n${itensResumo}\n\n` +
            `Total: ${fmt(totalCart + vlEntregaNotif)}\n` +
            `Pagamento: ${formaPagamentoTexto}\n\n` +
            `${linhaEndereco}`;

        return {
            id_estabelecimento: idEstabelecimento,
            mensagem,
            id_pedido: idPedido,
            id_produto: null
        };
    }

    // Envia na hora (usado só por Dinheiro / Cartão na entrega)
    async function enviarNotificacaoNovoPedidoDireto(enderecoCompleto, idPedido) {
        try {
            const payload = montarPayloadNotificacao(enderecoCompleto, idPedido);
            await api.post("/notificacoes/publico", payload);
        } catch (err) {
            console.error("=== ERRO AO ENVIAR NOTIFICACAO ===");
            console.error(err.response?.data || err);
        }
    }

    async function finalizarPedido() {
        if (envioEmAndamentoRef.current || enviando || pedidoBloqueado) return;

        if (!cartItems || cartItems.length === 0 || totalCart <= 0) {
            alertaSacolaVazia();
            return;
        }

        const slugAtual = localStorage.getItem("slug");
        let session_id = localStorage.getItem("session_id");
        if (!session_id) {
            // precisa PERSISTIR: o cancelamento do Pix lê o mesmo session_id do localStorage
            session_id = gerarUUID();
            try { localStorage.setItem("session_id", session_id); } catch (e) { /* ignora */ }
        }

        if (!slugAtual) {
            alerta("Erro: Estabelecimento não encontrado.");
            return;
        }

        envioEmAndamentoRef.current = true;
        setEnviando(true);
        setPedidoBloqueado(true);

        if (!idempotencyKeyRef.current) {
            idempotencyKeyRef.current = gerarUUID();
        }

        try {
            let forma_pagamento = pagamento === "pix" ? "PIX (Online)" : pagamento;

            if (pagamento === "cartao") {
                forma_pagamento = `Cartão (${tipoCartao})`;
            }

            const nomeFormatado = formatarNomeProprio(nome);
            const ehRetirada = tipoEntrega === "retirada";

            const enderecoCompleto = ehRetirada
                ? "Retirada no estabelecimento"
                : [
                    endereco,
                    numero,
                    complemento,
                    bairro,
                    cidade && `${cidade}/${uf}`
                ].filter(Boolean).join(", ");

            const itensPedido = cartItems.map(i => {
                const precoItem = Number(i.preco ?? i.valor ?? 0);
                const qtdItem = Number(i.qtd ?? 1);

                return {
                    id_produto: i.id_produto ?? i.id,
                    qtd: qtdItem,
                    vl_unitario: precoItem,
                    vl_total: precoItem * qtdItem,
                    observacao: i.observacao,
                    adicionais: i.adicionais || [],
                    oferta: i.oferta
                };
            });

            // Nunca envia item com valor zerado (o servidor também recusa)
            if (itensPedido.some(i => !(Number(i.vl_unitario) > 0) || !(Number(i.qtd) > 0))) {
                const erroItem = new Error("Item com valor zerado");
                erroItem.mensagemAmigavel = "Há um item com valor zerado na sua sacola. Remova-o e adicione novamente.";
                throw erroItem;
            }

            const vlEntrega = ehRetirada ? 0 : frete;
            // arredonda em centavos (24.99 + 15 = 39.989999999999995 em JS)
            const vlTotalFinal = Math.round((Number(totalCart) + Number(vlEntrega)) * 100) / 100;

            // A oferta pode ter aumentado o total depois do troco informado
            if (pagamento === "dinheiro" && Number(dinheiro) < vlTotalFinal) {
                const erroTroco = new Error("Troco insuficiente");
                erroTroco.mensagemAmigavel = "O total mudou. Volte em Pagamento e ajuste o valor do troco.";
                throw erroTroco;
            }

            const payload = {
                slug: slugAtual,
                session_id,
                idempotency_key: idempotencyKeyRef.current,
                nome_cliente: nomeFormatado,
                fone_cliente: fone,
                vl_subtotal: totalCart,
                vl_entrega: vlEntrega,
                vl_total: vlTotalFinal,
                endereco_entrega: ehRetirada
                    ? enderecoCompleto
                    : enderecoCompleto + (referencia ? ` | Ref: ${referencia}` : ""),
                rota: (!ehRetirada && posicao) ? `https://www.google.com/maps?q=${posicao[0]},${posicao[1]}` : "",
                forma_pagamento,
                dinheiro: pagamento === "dinheiro" ? Number(dinheiro) : 0,
                troco: pagamento === "dinheiro" ? Number(dinheiro) - vlTotalFinal : 0,
                local_consumo: ehRetirada ? "RETIRADA" : "DELIVERY",
                lat_entrega: (!ehRetirada && posicao) ? posicao[0] : null,
                lng_entrega: (!ehRetirada && posicao) ? posicao[1] : null,
                cidade_entrega: ehRetirada ? "" : cidade.trim(),
                uf_entrega: ehRetirada ? "" : uf.trim(),
                pino_confirmado: ehRetirada ? true : pinoConfirmado,
                // campos separados para salvar o endereço do cliente
                endereco_dados: ehRetirada ? undefined : { endereco, numero, bairro, cidade, uf, referencia },
                itens: itensPedido,
                brinde_token: localStorage.getItem(`brinde:${slugAtual}`) || undefined


                
            };

            // FLUXO DO PIX ONLINE (Agora envia slug e id_estabelecimento dinâmicos)
            if (pagamento === "pix") {
                // E-mail e CPF não são pedidos ao cliente: e-mail técnico gerado do celular, sem CPF
                const emailCliente = `${fone.replace(/\D/g, "") || "cliente"}@cliente99burger.com`;

                const pixRes = await api.post("/pix/gerar", {
                    id_pedido: 0,
                    slug: slugAtual,
                    fone_cliente: fone,
                    id_estabelecimento: idEstabelecimento,
                    transaction_amount: vlTotalFinal,
                    itens: itensPedido,
                    vl_subtotal: totalCart,
                    vl_entrega: vlEntrega,
                    local_consumo: payload.local_consumo,
                    lat_entrega: payload.lat_entrega,
                    lng_entrega: payload.lng_entrega,
                    cidade_entrega: payload.cidade_entrega,
                    uf_entrega: payload.uf_entrega,
                    description: `Pedido 99Burger - ${nomeFormatado}`,
                    payer: {
                        email: emailCliente,
                        first_name: nomeFormatado
                    }
                });

                const paymentId = pixRes.data.mp_payment_id;

                const payloadComMpId = { ...payload, mp_payment_id: paymentId, mp_qr_code: pixRes.data.mp_qr_code };
                const respostaPedido = await api.post("/pedidos/publico", payloadComMpId);
                const idPed = respostaPedido.data.id_pedido;

                // O pedido já está no banco com o mp_payment_id (o webhook sempre o encontra).
                // A notificação é criada pelo servidor quando o Pix for aprovado.
                pedidoPixRef.current = { idPedido: idPed, sessionId: session_id, slug: slugAtual };

                pixConfirmadoRef.current = false;

                setPixQrCodeBase64(pixRes.data.mp_qr_code_base64);
                setPixCopiaECola(pixRes.data.mp_qr_code);
                setMpPaymentId(paymentId);

                salvarPixPendente({
                    mpPaymentId: paymentId,
                    idPedido: idPed,
                    sessionId: session_id,
                    slug: slugAtual,
                    qrBase64: pixRes.data.mp_qr_code_base64,
                    copiaECola: pixRes.data.mp_qr_code
                });

                setPixGerado(true);
                setEnviando(false);
                return;
            }

            // FLUXO DE OUTROS PAGAMENTOS (Dinheiro / Cartão na entrega)
            const respostaPedido = await api.post("/pedidos/publico", payload);
            const idPed = respostaPedido.data.id_pedido;

            await enviarNotificacaoNovoPedidoDireto(enderecoCompleto, idPed);

            setCartItems([]);
            setTotalCart(0);
            setShowSucesso(true);
        } catch (err) {
            alerta(err?.response?.data?.error || err?.mensagemAmigavel || "Erro ao enviar pedido. Tente novamente.");
            if (err?.response) {
                idempotencyKeyRef.current = null;
            }
            envioEmAndamentoRef.current = false;
            setEnviando(false);
            setPedidoBloqueado(false);
        }
    }

    const irParaHistorico = () => {
        if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
        navigate("/historico", { replace: true });
    };

    // Home do cardápio da loja (mesma rota usada no botão "Voltar ao cardápio")
    function irParaHome(slugFallback = "") {
        if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
        const slugAtual = (localStorage.getItem("slug") || slugFallback || pedidoPixRef.current?.slug || "").trim();
        if (slugAtual) {
            navigate(`/cardapio_digital/${slugAtual}`, { replace: true });
        } else {
            // sem slug não há rota de loja válida: recarrega na raiz (nunca deixa a tela em branco)
            window.location.href = "/";
        }
    }

    // Cancela o pedido Pix no servidor (cobrança + pedido), limpa a sacola e volta para a Home.
    // Navega ANTES de esvaziar a sacola: com step === 4 a Revisão renderizada sem itens quebrava a tela.
    async function cancelarPixEFazerOutroPedido() {
        if (cancelandoPix) return;
        setCancelandoPix(true);

        const pendente = lerPixPendente();
        const ref = pedidoPixRef.current || {};
        const slugAtual = (localStorage.getItem("slug") || pendente?.slug || ref.slug || "").trim();
        const sessionId = localStorage.getItem("session_id") || pendente?.sessionId || ref.sessionId;
        const idPedido = pendente?.idPedido || ref.idPedido;

        if (idPedido && slugAtual && sessionId) {
            try {
                await api.post(
                    "/pedidos/cancelar-cliente",
                    { id_pedido: idPedido, slug: slugAtual, session_id: sessionId },
                    { timeout: 15000 }
                );
            } catch (err) {
                console.error(
                    "Erro ao cancelar Pix:",
                    "status:", err?.response?.status,
                    "data:", err?.response?.data,
                    "code:", err?.code,
                    "msg:", err?.message
                );
                setCancelandoPix(false);

                if (err?.response?.data?.codigo === "PEDIDO_JA_ACEITO") {
                    // O Pix já foi pago e aceito: segue o fluxo normal em vez de cancelar
                    alerta(err.response.data.mensagem || err.response.data.error);
                    verificarPix(true);
                    return;
                }

                alerta(err?.response?.data?.error || "Não foi possível cancelar agora. Verifique sua conexão e tente de novo.");
                return;
            }
        } else {
            console.warn("Cancelar Pix sem dados completos; limpando e voltando ao cardápio.", { idPedido, slugAtual, temSession: !!sessionId });
        }

        limparPixPendente();
        pedidoPixRef.current = { idPedido: null, sessionId: null, slug: null };

        // refs não causam re-render, então podem ser zeradas com segurança
        pixConfirmadoRef.current = true; // impede finalizarPixAprovado de rodar depois do cancelamento
        envioEmAndamentoRef.current = false;
        idempotencyKeyRef.current = null;

        irParaHome(slugAtual);

        // esvazia a sacola só depois de sair desta tela
        setTimeout(() => {
            setCartItems([]);
            setTotalCart(0);
        }, 150);
    }

    // Sacola vazia / subtotal zerado: avisa e, ao fechar o alerta, volta para a Home
    function alertaSacolaVazia() {
        voltarHomeAoFecharAlertaRef.current = true;
        alerta("Sua sacola está vazia. Escolha pelo menos um item antes de finalizar.");
    }

    function fecharAlerta() {
        setShowAlert(false);
        if (voltarHomeAoFecharAlertaRef.current) {
            voltarHomeAoFecharAlertaRef.current = false;
            irParaHome();
        }
    }

    const copiarChavePix = () => {
        navigator.clipboard.writeText(pixCopiaECola);
        setCopiado(true);
        setTimeout(() => setCopiado(false), 2500);
    };

    const STEPS = ["Dados", "Entrega", "Pagamento", "Revisão"];
    const totalPedido = totalCart + (tipoEntrega === "retirada" ? 0 : frete);

    // Trava: sacola sem itens ou subtotal R$ 0,00
    const sacolaInvalida = !cartItems || cartItems.length === 0 || totalCart <= 0;

    // Na Revisão (Step 4), se a sacola estiver inválida: alerta + volta para a Home.
    // Não dispara durante o Pix, nem quando o pedido acabou de ser enviado (sacola é limpa).
    useEffect(() => {
        if (step !== 4) return;
        if (!sacolaInvalida) return;
        if (pixGerado || pedidoBloqueado || showSucesso || pixPendenteNaEntrada) return;
        if (showAlert) return;
        alertaSacolaVazia();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, sacolaInvalida, pixGerado, pedidoBloqueado, showSucesso, pixPendenteNaEntrada]);

    const renderFreteBadge = () => (
        <>
            <div className="frete-badge">
                Taxa de entrega:{" "}
                <strong>
                    {calculandoFrete ? "Calculando..." : freteCalculado ? fmt(frete) : "A calcular"}
                </strong>

                {freteCalculado && freteInfo?.origem === "fixo" && (
                    <span className="tag-info" style={{ marginLeft: 6 }}>fixa</span>
                )}

                {freteCalculado && freteInfo?.zona && (
                    <span className="tag-info" style={{ marginLeft: 6 }}>{freteInfo.zona}</span>
                )}

                {freteCalculado && Number.isFinite(freteInfo?.distancia_km) && (
                    <span className="tag-info" style={{ marginLeft: 6 }}>
                        {freteInfo.distancia_km.toFixed(1).replace(".", ",")} km
                    </span>
                )}
            </div>

            {enderecoConfirmado && !calculandoFrete && !freteCalculado && (
                <div className="frete-aviso">
                    Não conseguimos calcular a taxa para este local. Ajuste o pino no mapa e tente de novo.
                </div>
            )}
        </>
    );

    const stepVisual = (tipoEntrega === "retirada" && step >= 3) ? step - 1 : step;

    // Sacola vazia: não deixa o cliente andar pelas etapas (nem chegar na revisão com R$ 0,00).
    // Não bloqueia quando o pedido acabou de ser enviado (sucesso), nem durante o fluxo do Pix.
    const sacolaVazia = !cartItems || cartItems.length === 0;
    if (sacolaVazia && step !== 4 && !showSucesso && !pixGerado && !pedidoBloqueado && !pixPendenteNaEntrada) {
        const slugVolta = localStorage.getItem("slug");
        return (
            <div className="checkout-page">
                <Navbar />
                <div className="checkout-wrapper">
                    <div className="box-checkout">
                        <h3 className="box-title">Sua sacola está vazia</h3>
                        <p style={{ margin: "8px 0 18px", opacity: 0.8 }}>
                            Adicione pelo menos um item no cardápio para finalizar o pedido.
                        </p>
                        <button
                            className="btn-checkout"
                            onClick={() => (slugVolta ? navigate(`/${slugVolta}`) : navigate(-1))}
                        >
                            Voltar ao cardápio
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="checkout-page">
            <Navbar />

            {showAlert && (
                <AlertModal
                    tipo={tipoAlert}
                    mensagem={msgAlert}
                    onClose={fecharAlerta}
                />
            )}

            {showSucesso && (
                <ModalSucesso onClose={irParaHistorico} />
            )}

            <div className="checkout-wrapper">
                <div className="stepper">
                    {STEPS.map((label, i) => {
                        const num = i + 1;
                        const done = stepVisual > num;
                        const active = stepVisual === num;

                        return (
                            <div key={num} className={`stepper-item ${active ? "active" : ""} ${done ? "done" : ""}`}>
                                <div className={`stepper-circle ${active || done ? "active" : ""}`}>
                                    {done ? "✓" : num}
                                </div>
                                <span className={`stepper-label ${active ? "active" : ""}`}>{label}</span>
                            </div>
                        );
                    })}
                </div>

                {step === 1 && (
                    <div className="box-checkout">
                        <h3 className="box-title">Seus Dados</h3>

                        <div className="input-group">
                            <label>Nome Completo <span className="obrig">*</span></label>
                            <input
                                value={nome}
                                onChange={e => setNome(e.target.value)}
                                onBlur={() => setNome(formatarNomeProprio(nome))}
                                placeholder="Ex: Wellington Miranda"
                            />
                        </div>

                        <div className="input-group espacamento-top">
                            <label>WhatsApp / Telefone <span className="obrig">*</span></label>
                            <input
                                value={fone}
                                onChange={e => setFone(e.target.value)}
                                placeholder="(15) 99999-9999"
                            />
                        </div>

                        <div className="input-group espacamento-top">
                            <label>Como você quer receber seu pedido? <span className="obrig">*</span></label>

                            {somenteRetirada ? (
                                <p className="campo-dica-erro" style={{ color: "inherit" }}>
                                    Este estabelecimento funciona apenas por retirada no local.
                                </p>
                            ) : (
                                <div className="payment-selector">
                                    <button
                                        type="button"
                                        className={`pay-btn ${tipoEntrega === "entrega" ? "active" : ""}`}
                                        onClick={() => {
                                            setTipoEntrega("entrega");
                                            if (!freteCalculado) setEnderecoConfirmado(false);
                                        }}
                                    >
                                        Entrega
                                    </button>

                                    <button
                                        type="button"
                                        className={`pay-btn ${tipoEntrega === "retirada" ? "active" : ""}`}
                                        onClick={() => setTipoEntrega("retirada")}
                                    >
                                        Retirada no local
                                    </button>
                                </div>
                            )}
                        </div>

                        <button className="btn-checkout espacamento-top" onClick={navigateNext}>
                            Continuar
                        </button>
                    </div>
                )}

                {step === 2 && tipoEntrega === "entrega" && entregaEtapa === "metodo" && (
                    <div className="box-checkout">
                        <h3 className="box-title">Entrega</h3>

                        {buscandoSalvos && <p className="gps-dica" role="status">Procurando seus endereços salvos...</p>}

                        {mostrarSalvos ? (
                            <>
                                <EnderecosSalvos
                                    lista={enderecosSalvos}
                                    selecionado={enderecoSalvoId}
                                    onSelecionar={usarEnderecoSalvo}
                                    onLiberar={liberarEnderecoSalvo}
                                    onNovo={usarOutroEndereco}
                                />
                                <div className="footer-buttons">
                                    <button className="btn-back" onClick={navigateBack}>Voltar</button>
                                </div>
                            </>
                        ) : (
                        <>
                        {enderecosSalvos.length > 0 && (
                            <button type="button" className="end-novo-btn" onClick={() => setUsandoNovoEndereco(false)}>
                                📍 Ver meus endereços salvos
                            </button>
                        )}

                        {renderFreteBadge()}

                        <button
                            type="button"
                            className="btn-gps-localizacao espacamento-top"
                            onClick={usarMinhaLocalizacaoGPS}
                            disabled={obtendoGps}
                        >
                            {obtendoGps ? (
                                <span key="gps-carregando">
                                    <span className="spinner"></span> <span>Localizando seu GPS...</span>
                                </span>
                            ) : (
                                <span key="gps-parado">📍 Usar minha localização atual (GPS)</span>
                            )}
                        </button>
                        <p className="gps-dica">Ideal para sítios, chácaras ou se você não souber o CEP</p>

                        <div className="payment-selector espacamento-top">
                            {[
                                { id: "endereco", label: "Endereço" },
                                { id: "cep", label: "CEP" },
                                { id: "link", label: "Link" },
                                { id: "mapa", label: "Mapa" }
                            ].map(op => (
                                <button
                                    key={op.id}
                                    type="button"
                                    className={`pay-btn ${metodoEntrega === op.id ? "active" : ""}`}
                                    onClick={() => setMetodoEntrega(op.id)}
                                >
                                    {op.label}
                                </button>
                            ))}
                        </div>

                        {metodoEntrega === "endereco" && (
                            <div className="loc-opcao">
                                <div className="loc-opcao-titulo">Procure seu endereço</div>

                                <div className="input-group" style={{ position: "relative" }}>
                                    <label>
                                        Endereço
                                        {buscandoSugestoes && <span className="tag-info">buscando...</span>}
                                    </label>

                                    <input
                                        value={enderecoBusca}
                                        onChange={handleEnderecoBuscaChange}
                                        onFocus={() => {
                                            if (sugestoesEndereco.length > 0) setMostrarSugestoes(true);
                                        }}
                                        onBlur={() => setTimeout(() => setMostrarSugestoes(false), 150)}
                                        placeholder="Digite rua, bairro e cidade"
                                        autoComplete="off"
                                    />

                                    {mostrarSugestoes && sugestoesEndereco.length > 0 && (
                                        <ul className="sugestoes-lista">
                                            {sugestoesEndereco.map((s, i) => (
                                                <li
                                                    key={`${s.lat}-${s.lng}-${i}`}
                                                    className="sugestao-item"
                                                    onMouseDown={() => selecionarSugestaoEndereco(s)}
                                                >
                                                    <strong>{s.principal || s.label}</strong>
                                                    {(s.secundario || s.bairro) && (
                                                        <span style={{ display: "block", fontSize: "0.75rem", color: "#888" }}>
                                                            {s.secundario || s.bairro}
                                                        </span>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            </div>
                        )}

                        {metodoEntrega === "cep" && (
                            <div className="loc-opcao">
                                <div className="loc-opcao-titulo">Informe seu CEP</div>

                                <div className="input-group">
                                    <label>
                                        CEP
                                        {cepStatus === "buscando" && <span className="tag-info">buscando...</span>}
                                        {cepStatus === "ok" && <span className="tag-ok">encontrado</span>}
                                        {cepStatus === "erro" && <span className="tag-erro">não encontrado</span>}
                                    </label>

                                    <input
                                        value={cep}
                                        onChange={handleCep}
                                        placeholder="00000-000"
                                        maxLength={8}
                                        className={cepStatus === "erro" ? "input-erro" : cepStatus === "ok" ? "input-ok" : ""}
                                    />

                                    {cepStatus === "erro" && (
                                        <p className="campo-dica-erro">CEP não encontrado. Confira o número ou escolha outro método.</p>
                                    )}
                                </div>
                            </div>
                        )}

                        {metodoEntrega === "link" && (
                            <div className="loc-opcao">
                                <div className="loc-opcao-titulo">Cole uma localização</div>

                                <div className="input-group">
                                    <label>
                                        Link ou coordenadas
                                        {locStatus === "ok" && <span className="tag-ok">localização encontrada</span>}
                                        {locStatus === "erro" && <span className="tag-erro">não reconhecido</span>}
                                    </label>

                                    <input
                                        value={locInput}
                                        onChange={handleLocInput}
                                        placeholder="Cole aqui o link do Google Maps ou coordenadas"
                                        className={locStatus === "erro" ? "input-erro" : locStatus === "ok" ? "input-ok" : ""}
                                    />
                                </div>
                            </div>
                        )}

                        {metodoEntrega === "mapa" && (
                            <div className="loc-opcao">
                                <div className="loc-opcao-titulo">Arraste o mapa até o pino ficar no portão ou porteira</div>
                            </div>
                        )}

                        <div className="loc-opcao" ref={mapaPreviewRef}>
                            <div className="loc-opcao-titulo">Mapa da entrega</div>

                            {!configCarregada ? (
                                <div className="mapa-container"><div className="mapa-carregando">Carregando mapa...</div></div>
                            ) : (
                                <MapaErrorBoundary confirmado={pinoConfirmado} onConfirmarSemMapa={confirmarSemMapa}><MapaEntrega posicao={posicao} onSelect={handleMapaManualDrag} onConfirmar={confirmarPino} confirmado={pinoConfirmado} /></MapaErrorBoundary>
                            )}
                        </div>

                        {enderecoConfirmado && (
                            <div className="revisao-secao">
                                <p><strong>Local selecionado</strong></p>
                                <p>{endereco || "Endereço pelo mapa"} {bairro && `- ${bairro}`}</p>
                                <p>{cidade && uf ? `${cidade}/${uf}` : ""}</p>
                            </div>
                        )}
                        <div className="footer-buttons">
                            <button className="btn-back" onClick={navigateBack}>Voltar</button>
                            <button
                                className="btn-checkout"
                                onClick={navigateNext}
                                disabled={localizandoTexto || calculandoFrete}
                            >
                                Continuar
                            </button>
                        </div>
                        </>
                        )}
                    </div>
                )}

                {step === 2 && tipoEntrega === "entrega" && entregaEtapa === "detalhes" && (
                    <div className="box-checkout" ref={detalhesRef}>
                        <h3 className="box-title">Conferir entrega</h3>

                        {renderFreteBadge()}

                        {!freteCalculado && !calculandoFrete && !localizandoTexto && (
                            <button
                                type="button"
                                className="end-novo-btn"
                                onClick={() => { setUsandoNovoEndereco(true); setEntregaEtapa("metodo"); }}
                            >
                                📍 Ajustar o local no mapa
                            </button>
                        )}

                        {(localizandoTexto || avisoEnderecoPino) && (
                            <div className="frete-aviso">
                                {localizandoTexto ? "Atualizando o pino e a taxa de entrega pelo endereço digitado..." : avisoEnderecoPino}
                            </div>
                        )}

                        <div className="secao-label espacamento-top">Dados do endereço</div>

                        <div className="input-row espacamento-top">
                            <div className="input-group" style={{ flex: 4 }}>
                                <label>Rua <span className="obrig">*</span></label>
                                <input
                                    value={endereco}
                                    onChange={e => { setEndereco(e.target.value); agendarLocalizarPeloTexto({ endereco: e.target.value }); }}
                                    placeholder="Nome da rua"
                                />
                            </div>

                            <div className="input-group" style={{ flex: 2 }}>
                                <label>Nº <span className="obrig">*</span></label>
                                <div className="numero-wrap">
                                    <input
                                        value={numero}
                                        onChange={e => setNumero(e.target.value)}
                                        placeholder="123"
                                    />
                                    <button
                                        type="button"
                                        className={`btn-sem-numero ${numero === "S/N" ? "ativo" : ""}`}
                                        onClick={() => setNumero(numero === "S/N" ? "" : "S/N")}
                                    >
                                        S/N
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div className="input-row espacamento-top">
                            <div className="input-group" style={{ flex: 2 }}>
                                <label>Bairro <span className="obrig">*</span></label>
                                <input
                                    value={bairro}
                                    onChange={e => { setBairro(e.target.value); agendarLocalizarPeloTexto({ bairro: e.target.value }); }}
                                    placeholder="Bairro"
                                />
                            </div>

                            <div className="input-group" style={{ flex: 2 }}>
                                <label>Cidade <span className="obrig">*</span></label>
                                <input
                                    value={cidade}
                                    onChange={e => { setCidade(e.target.value); agendarLocalizarPeloTexto({ cidade: e.target.value }); }}
                                    placeholder="Cidade"
                                />
                            </div>

                            <div className="input-group" style={{ flex: 1 }}>
                                <label>UF <span className="obrig">*</span></label>
                                <input
                                    value={uf}
                                    onChange={e => { const v = e.target.value.toUpperCase(); setUf(v); agendarLocalizarPeloTexto({ uf: v }); }}
                                    placeholder="SP"
                                    maxLength={2}
                                />
                            </div>
                        </div>

                        <div className="input-group espacamento-top">
                            <label>Complemento (opcional)</label>
                            <input
                                value={complemento}
                                onChange={e => setComplemento(e.target.value)}
                                placeholder="Apto, bloco, casa dos fundos..."
                            />
                        </div>

                        <div className="input-group espacamento-top">
                            <label>Ponto de Referência (opcional)</label>
                            <input
                                value={referencia}
                                onChange={e => setReferencia(e.target.value)}
                                placeholder="Ex: Portão azul, próximo ao mercado..."
                            />
                        </div>

                        <div className="footer-buttons">
                            <button className="btn-back" onClick={navigateBack}>Voltar</button>
                            <button className="btn-checkout" onClick={navigateNext}>Continuar</button>
                        </div>
                    </div>
                )}

                {step === 3 && (
                    <div className="box-checkout">
                        <h3 className="box-title">Pagamento</h3>

                        <div className="payment-selector">
                            {[
                                { id: "pix", label: "PIX Online" },
                                { id: "cartao", label: "Cartão (Entrega)" },
                                { id: "dinheiro", label: "Dinheiro (Entrega)" }
                            ].map(op => (
                                <button
                                    key={op.id}
                                    className={`pay-btn ${pagamento === op.id ? "active" : ""}`}
                                    onClick={() => setPagamento(op.id)}
                                >
                                    {op.label}
                                </button>
                            ))}
                        </div>

                        {pagamento === "pix" && (
                            <div className="pix-info espacamento-top">
                                O QR Code Pix será gerado após você clicar em <strong>Revisar Pedido</strong> e confirmar no final.
                            </div>
                        )}

                        {pagamento === "cartao" && (
                            <div className="cartao-opcoes">
                                <button
                                    className={`cartao-btn ${tipoCartao === "credito" ? "active" : ""}`}
                                    onClick={() => setTipoCartao("credito")}
                                >
                                    Crédito
                                </button>

                                <button
                                    className={`cartao-btn ${tipoCartao === "debito" ? "active" : ""}`}
                                    onClick={() => setTipoCartao("debito")}
                                >
                                    Débito
                                </button>
                            </div>
                        )}

                        {pagamento === "dinheiro" && (
                            <div className="input-group espacamento-top">
                                <label>Troco para quanto? Total do pedido: {fmt(totalPedido)}</label>
                                <input
                                    type="number"
                                    value={dinheiro}
                                    onChange={e => setDinheiro(e.target.value)}
                                    placeholder={`Ex: ${Math.ceil(totalPedido)}`}
                                />

                                {dinheiro && Number(dinheiro) >= totalPedido && (
                                    <p className="troco-info">
                                        Troco: <strong>{fmt(Number(dinheiro) - totalPedido)}</strong>
                                    </p>
                                )}
                            </div>
                        )}

                        <div className="footer-buttons">
                            <button className="btn-back" onClick={navigateBack}>Voltar</button>
                            <button className="btn-checkout" onClick={navigateNext}>Revisar Pedido</button>
                        </div>
                    </div>
                )}

                {step === 4 && (
                    <div className="box-checkout">
                        <h3 className="box-title">Revisão</h3>

                        {!pixGerado ? (
                            <>
                                <div className="revisao-secao">
                                    <p><strong>{formatarNomeProprio(nome)}</strong> — {fone}</p>
                                    {tipoEntrega === "retirada" ? (
                                        <p><strong>Retirada no estabelecimento</strong></p>
                                    ) : (
                                        <>
                                            <p>{endereco}, {numero} {complemento && `- ${complemento}`}</p>
                                            <p>{bairro} - {cidade}/{uf}</p>
                                        </>
                                    )}
                                </div>

                                <div className="revisao-secao">
                                    <p className="revisao-titulo">Itens</p>

                                    {cartItems.length === 0 ? (
                                        <p>Nenhum item na sacola.</p>
                                    ) : (
                                        cartItems.map((item, i) => {
                                            const precoItem = Number(item.preco ?? item.valor ?? 0);
                                            const qtdItem = Number(item.qtd ?? 1);

                                            return (
                                                <div key={i} className="revisao-produto-item">
                                                    <div className="revisao-produto-linha">
                                                        <span>{qtdItem}x {item.nome}</span>
                                                        <span>{fmt(precoItem * qtdItem)}</span>
                                                    </div>

                                                    {(item.adicionais || []).length > 0 && (
                                                        <div className="revisao-adicionais-lista">
                                                            {agruparAdicionais(item.adicionais).map((grupo, gi) => (
                                                                <div key={gi} className="revisao-grupo">
                                                                    {grupo.descricao && (
                                                                        <span className="revisao-grupo-titulo">{grupo.descricao}</span>
                                                                    )}
                                                                    {grupo.itens.map((a, ai) => {
                                                                        const vl = Number(a.vl_item ?? a.valor ?? 0) * Number(a.qtd_item ?? 1);
                                                                        return (
                                                                            <div key={ai} className="revisao-adicional-linha">
                                                                                <span>+ {a.nome_formatado ?? a.nome ?? a.nome_item}</span>
                                                                                <span>{vl > 0 ? fmt(vl) : "incluso"}</span>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}

                                                    {(item.removidos || []).map((r, ri) => (
                                                        <p key={ri} className="revisao-obs">SEM {String(r).toUpperCase()}</p>
                                                    ))}

                                                    {item.oferta && <p className="revisao-obs">🔥 {item.oferta === "DESCONTO_10" ? "10" : "20"}% OFF aplicado</p>}

                                                    {(() => {
                                                        const obsCliente = item.obs_cliente !== undefined
                                                            ? item.obs_cliente
                                                            : ((item.adicionais || []).length > 0 ? "" : item.observacao);
                                                        return obsCliente ? <p className="revisao-obs">Obs: {obsCliente}</p> : null;
                                                    })()}
                                                </div>
                                            );
                                        })
                                    )}
                                </div>

                                <OfertaSacola
                                    idEstabelecimento={idEstabelecimento}
                                    nome={nome}
                                    fone={fone}
                                    cartItems={cartItems}
                                    subtotal={totalCart}
                                    disabled={enviando || pedidoBloqueado}
                                    onAdicionar={adicionarOferta}
                                />

                                <BrindeResumo fone={fone} subtotal={totalCart} />

                                <div className="valores-box">
                                    <div className="valor-linha">
                                        <span>Subtotal</span>
                                        <span>{fmt(totalCart)}</span>
                                    </div>

                                    <div className="valor-linha">
                                        <span>Entrega</span>
                                        <span>{tipoEntrega === "retirada" ? "Grátis (retirada)" : fmt(frete)}</span>
                                    </div>

                                    <div className="valor-linha total">
                                        <span>Total</span>
                                        <span>{fmt(totalPedido)}</span>
                                    </div>
                                </div>

                                {tipoEntrega === "entrega" && motoboy && (
                                    <div className="checkout-motoboy">
                                        <div className="checkout-motoboy-info">
                                            <span className="checkout-motoboy-icone">🛵</span>
                                            <div>
                                                <span className="checkout-motoboy-label">Seu entregador</span>
                                                <strong className="checkout-motoboy-nome">{motoboy.primeiro_nome}</strong>
                                                <span className="checkout-motoboy-fone">{formatarTelefone(motoboy.telefone)}</span>
                                            </div>
                                        </div>
                                        <a
                                            className="checkout-motoboy-btn"
                                            href={linkWhatsApp(
                                                motoboy.telefone,
                                                `Olá, ${motoboy.primeiro_nome}! Sou ${formatarNomeProprio(nome).split(" ")[0] || "cliente"} e estou fazendo um pedido de entrega pelo cardápio digital.`
                                            )}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                        >
                                            WhatsApp
                                        </a>
                                    </div>
                                )}

                                <div className="footer-buttons">
                                    <button className="btn-back" onClick={navigateBack} disabled={enviando || pedidoBloqueado}>
                                        Voltar
                                    </button>

                                    <button
                                        className={`btn-checkout ${enviando ? "enviando" : ""}`}
                                        onClick={finalizarPedido}
                                        disabled={enviando || pedidoBloqueado || sacolaInvalida}
                                    >
                                        {enviando ? (
                                            <>
                                                <span className="spinner"></span> Gerando Pedido...
                                            </>
                                        ) : (
                                            pagamento === "pix" ? "Gerar Pix e Pagar" : "Finalizar Pedido"
                                        )}
                                    </button>
                                </div>
                            </>
                        ) : (
                            <div className="pix-box-container">
                                <h4 className="pix-titulo">Aguardando Pagamento Pix</h4>
                                <p className="pix-subtitulo">
                                    Escaneie o QR Code ou copie o código abaixo para pagar no seu aplicativo do banco.
                                </p>

                                <div className="pix-qr-wrapper">
                                    <img
                                        src={`data:image/jpeg;base64,${pixQrCodeBase64}`}
                                        alt="QR Code Pix"
                                        className="pix-qr-img"
                                    />
                                </div>

                                <div className="pix-copia-cola-wrapper">
                                    <textarea
                                        readOnly
                                        value={pixCopiaECola}
                                        className="pix-textarea"
                                    />
                                    <button
                                        type="button"
                                        className={`btn-checkout ${copiado ? "btn-copiado" : ""}`}
                                        onClick={copiarChavePix}
                                    >
                                        {copiado ? "Copiado com Sucesso! ✓" : "Copiar Chave Pix"}
                                    </button>
                                </div>

                                <div className="pix-status-loading">
                                    <span className="spinner-pix"></span>
                                    <span>Identificando pagamento automaticamente...</span>
                                </div>

                                <button
                                    type="button"
                                    className="btn-back"
                                    style={{ marginTop: 12 }}
                                    onClick={() => verificarPix(true)}
                                >
                                    Já paguei, verificar agora
                                </button>

                                <button
                                    type="button"
                                    className="btn-cancelar-pix"
                                    onClick={cancelarPixEFazerOutroPedido}
                                    disabled={cancelandoPix}
                                >
                                    {cancelandoPix ? "Cancelando..." : "Cancelar este Pix e fazer outro pedido"}
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

// Qualquer erro de renderização aqui mostra uma mensagem em vez de tela branca
export function Checkout() {
    return (
        <ErrorBoundary mensagem="Não foi possível carregar esta tela. Seu nome e telefone continuam salvos.">
            <CheckoutInterno />
        </ErrorBoundary>
    );
}

export default Checkout;