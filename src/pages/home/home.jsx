import { useEffect, useState, useCallback, useContext } from "react";
import { useParams } from "react-router-dom";
import Navbar from "../../components/navbar/navbar.jsx";
import ProdutoVitrine from "../../components/produto-vitrine/produto-vitrine.jsx";
import CategoriaBarra from "../../components/categoria-barra/categoria-barra";
import { CartContext } from "../../contexts/cart-context.jsx";
import api from "../../services/api.js";
import { gerarUUID } from "../../utils/uuid.js";
import AvaliacoesLoja from "./avaliacoes-loja.jsx";
import "./home.css";

const DIAS_SEMANA = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const DIAS_SCHEMA = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SITE_URL = "https://cardapio-cliente.vercel.app";

/* ================= SEO ================= */

// Junta os campos do estabelecimento, venham de onde vierem na resposta da API
function montarEstabelecimento(dados) {
  const d = dados || {};
  return { ...d, ...(d.estabelecimento || {}), ...(d.configuracoes || {}) };
}

function setMeta(attr, chave, conteudo) {
  if (!conteudo) return;
  let el = document.head.querySelector(`meta[${attr}="${chave}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, chave);
    document.head.appendChild(el);
  }
  el.setAttribute("content", conteudo);
}

function setCanonical(url) {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", url);
}

function setJsonLd(obj) {
  let el = document.head.querySelector('script[type="application/ld+json"][data-seo="restaurante"]');
  if (!el) {
    el = document.createElement("script");
    el.setAttribute("type", "application/ld+json");
    el.setAttribute("data-seo", "restaurante");
    document.head.appendChild(el);
  }
  el.textContent = JSON.stringify(obj);
}

function hhmm(h) {
  return h ? String(h).substring(0, 5) : "";
}

function aplicarSeo(slug, dados, semana) {
  const est = montarEstabelecimento(dados);
  const nome = est.nome || est.nome_fantasia || "";
  if (!nome) return;

  const cidade = est.cidade || "";
  const estado = est.estado || "";
  const rua = est.rua || "";
  const numero = est.numero || "";
  const logo = est.logo || est.url_logo || "";
  const abertura = hhmm(est.horario_abertura || est.abertura);
  const fechamento = hhmm(est.horario_fechamento || est.fechamento);

  const url = `${SITE_URL}/cardapio_digital/${slug}`;
  const local = cidade && estado ? `${cidade}/${estado}` : cidade || estado;

  const titulo = local
    ? `${nome} - Cardápio Digital e Delivery em ${local} | Peça Online`
    : `${nome} - Cardápio Digital e Delivery | Peça Online`;

  const descricao =
    `Veja o cardápio digital do ${nome}${local ? ` em ${local}` : ""} e faça seu pedido online com entrega.` +
    (abertura && fechamento ? ` Funcionamos das ${abertura} às ${fechamento}.` : "");

  document.title = titulo;
  setMeta("name", "description", descricao);
  setMeta("property", "og:type", "restaurant.restaurant");
  setMeta("property", "og:title", titulo);
  setMeta("property", "og:description", descricao);
  setMeta("property", "og:image", logo);
  setMeta("property", "og:url", url);
  setCanonical(url);

  const ld = {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    name: nome,
    url,
    hasMenu: url,
    acceptsReservations: false,
    address: {
      "@type": "PostalAddress",
      streetAddress: [rua, numero].filter(Boolean).join(", "),
      addressLocality: cidade,
      addressRegion: estado,
      addressCountry: "BR"
    }
  };
  if (logo) {
    ld.image = logo;
    ld.logo = logo;
  }

  // Prefere o horário de cada dia da semana; se não houver, usa o horário geral
  const dias = (semana || []).filter(
    (d) => !(d.fechado === true || Number(d.fechado) === 1) && d.horario_abertura && d.horario_fechamento
  );
  if (dias.length > 0) {
    ld.openingHoursSpecification = dias.map((d) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: DIAS_SCHEMA[d.dia_semana],
      opens: hhmm(d.horario_abertura),
      closes: hhmm(d.horario_fechamento)
    }));
  } else if (abertura && fechamento) {
    ld.openingHoursSpecification = [
      {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: DIAS_SCHEMA,
        opens: abertura,
        closes: fechamento
      }
    ];
  }

  setJsonLd(ld);
}

/* ================= COMPONENTE ================= */

function Home() {
  const { id } = useParams();
  const [produtos, setProdutos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [rolou, setRolou] = useState(false);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(null);
  const [busca, setBusca] = useState("");

  const [estaAberto, setEstaAberto] = useState(true);
  const [horarios, setHorarios] = useState({ abertura: "", fechamento: "" });
  const [horariosSemana, setHorariosSemana] = useState([]);
  const [diaAtual, setDiaAtual] = useState(null);

  // Pegamos showCart para esconder a barra flutuante quando o carrinho abrir
  const { cartItems, totalCart, showCart, setShowCart } = useContext(CartContext);

  const imagemPadrao = "https://placehold.co/300x300?text=Sem+Foto";

  const carregarDados = useCallback(async () => {
    if (!id) return;
    try {
      setLoading(true);
      setErro(null);
      const [resProdutos, resCategorias] = await Promise.all([
        api.get(`/cardapio_digital/${id}`),
        api.get(`/categorias_digital/${id}`)
      ]);
      const dadosProdutos = resProdutos.data;
      setEstaAberto(dadosProdutos.esta_aberto);
      setHorarios(dadosProdutos.configuracoes || {});
      setHorariosSemana(dadosProdutos.horarios_semana || []);
      setDiaAtual(dadosProdutos.dia_semana_atual ?? null);

      // SEO dinâmico: título, meta tags, canonical e JSON-LD
      try {
        aplicarSeo(id, dadosProdutos, dadosProdutos.horarios_semana);
      } catch (e) {
        console.error("Erro ao aplicar SEO", e);
      }

      const todosProdutos = dadosProdutos.lista_produtos || [];
      const produtosComEstoque = todosProdutos.filter(p => {
        if (p.qtd === null || p.qtd === undefined) return true;
        return Number(p.qtd) > 0;
      });

      setProdutos(produtosComEstoque);
      setCategorias(resCategorias.data || []);
    } catch (err) {
      console.error("Erro ao carregar dados", err);
      setErro("Ops! Não conseguimos carregar o cardápio no momento.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  // Monitora o scroll para colar a barra de categorias no topo
  useEffect(() => {
    const monitorarScroll = () => {
      // Quando rola mais de 120px (passa da busca), ativa o modo topo fixo
      setRolou(window.scrollY > 120);
    };
    window.addEventListener("scroll", monitorarScroll);
    return () => window.removeEventListener("scroll", monitorarScroll);
  }, []);

  useEffect(() => {
    if (id) {
      localStorage.setItem("slug", id);
      const brinde = new URLSearchParams(window.location.search).get("brinde");
      if (brinde) localStorage.setItem(`brinde:${id}`, brinde);
      let sessionId = localStorage.getItem("session_id") || gerarUUID();
      localStorage.setItem("session_id", sessionId);
      carregarDados();
    }
  }, [id, carregarDados]);

  const produtosFiltrados = produtos.filter(p =>
    p.nome.toLowerCase().includes(busca.toLowerCase()) ||
    (p.descricao && p.descricao.toLowerCase().includes(busca.toLowerCase()))
  );

  const produtosPorCategoria = produtosFiltrados.reduce((acc, produto) => {
    const categoriaNome = produto.categoria || "Outros";
    if (!acc[categoriaNome]) acc[categoriaNome] = [];
    acc[categoriaNome].push(produto);
    return acc;
  }, {});

  const fmtHora = (h) => h ? h.substring(0, 5) : "";

  const totalItensSacola = cartItems.reduce((acc, item) => acc + Number(item.qtd || 1), 0);

  const formatarValor = (v) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);

  if (loading) {
    return (
      <div className="center-page">
        <div className="loader"></div>
        <p className="loading-text">Carregando Cardápio...</p>
      </div>
    );
  }

  if (erro) {
    return (
      <div className="center-page">
        <h2 className="error-title">{erro}</h2>
        <button onClick={carregarDados} className="btn-recarregar">Tentar Novamente</button>
      </div>
    );
  }

  if (!estaAberto) {
    const ehDiaFechado = (d) => d.fechado === true || Number(d.fechado) === 1;

    // Próxima abertura (a API já pula dias com fechado = 1)
    const temProximaAbertura = Boolean(horarios.abertura);
    let rotuloAbertura = "Voltamos às";
    if (horarios.dias_ate_abrir === 0) rotuloAbertura = "Abrimos hoje às";
    else if (horarios.dias_ate_abrir === 1) rotuloAbertura = "Abrimos amanhã às";
    else if (horarios.dias_ate_abrir > 1) rotuloAbertura = `Abrimos ${DIAS_SEMANA[horarios.dia_semana]} às`;

    const semanaOrdenada = [...horariosSemana].sort((a, b) => a.dia_semana - b.dia_semana);

    return (
      <div className="fechado-page">
        <div className="fechado-card">
          <div className="fechado-lua">🌙</div>
          <h1>Estamos fechados</h1>
          <p className="fechado-msg">No momento não estamos recebendo pedidos.</p>

          {temProximaAbertura ? (
            <div className="fechado-horario-destaque">
              <span className="fechado-label">{rotuloAbertura}</span>
              <span className="fechado-hora">{fmtHora(horarios.abertura)}</span>
            </div>
          ) : (
            <p className="fechado-msg">Sem previsão de abertura no momento.</p>
          )}

          {semanaOrdenada.length > 0 ? (
            <div className="fechado-semana">
              <h3 className="fechado-semana-titulo">Horário de funcionamento</h3>
              <ul className="fechado-semana-lista">
                {semanaOrdenada.map((d) => {
                  const fechadoDia = ehDiaFechado(d);
                  const classes = ["fechado-semana-item"];
                  if (d.dia_semana === diaAtual) classes.push("hoje");
                  if (fechadoDia) classes.push("dia-fechado");
                  return (
                    <li key={d.dia_semana} className={classes.join(" ")}>
                      <span className="fechado-semana-dia">{DIAS_SEMANA[d.dia_semana]}</span>
                      <span className="fechado-semana-horas">
                        {fechadoDia
                          ? "Fechado"
                          : `${fmtHora(d.horario_abertura)} – ${fmtHora(d.horario_fechamento)}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            horarios.abertura && (
              <p className="fechado-rodape">
                Funcionamos das <strong>{fmtHora(horarios.abertura)}</strong> às <strong>{fmtHora(horarios.fechamento)}</strong>
              </p>
            )
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="home-container">
      <Navbar
        showMenu={true}
        valorBusca={busca}
        onPesquisar={(texto) => setBusca(texto)}
      />

      {/* Quando rola a tela, adiciona a classe 'topo' para grudar no topo */}
      <div className={rolou ? "topo" : "normal"}>
        <CategoriaBarra dados={categorias} />
      </div>

      <div className={`main-container ${totalItensSacola > 0 ? "com-sacola-flutuante" : ""}`}>
        {/* Nota média da loja (o selo só aparece quando há avaliação) */}
        <div style={{ display: "flex", justifyContent: "flex-start", marginBottom: 12 }}>
          <AvaliacoesLoja slug={id} />
        </div>

        {Object.entries(produtosPorCategoria).length > 0 ? (
          Object.entries(produtosPorCategoria).map(([categoria, listaProdutos]) => (
            <div key={categoria} id={categoria} className="category-section">
              <h2 className="category-title">{categoria}</h2>
              <div className="product-grid">
                {listaProdutos.map((prod) => (
                  <ProdutoVitrine
                    key={prod.id_produto}
                    id_produto={prod.id_produto}
                    nome={prod.nome}
                    preco={prod.preco}
                    foto={prod.url_foto || imagemPadrao}
                    descricao={prod.descricao}
                    estoque={prod.qtd}
                  />
                ))}
              </div>
            </div>
          ))
        ) : (
          <div className="busca-vazia">
            <p>Nenhum produto encontrado para "{busca}"</p>
          </div>
        )}
      </div>

      {/* A BARRA FLUTUANTE DA SACOLA (SOME AUTOMATICAMENTE SE A SACOLA LATERAL ABRIR) */}
      {totalItensSacola > 0 && !showCart && (
        <div className="barra-sacola-flutuante-wrapper">
          <button
            type="button"
            className="barra-sacola-flutuante"
            onClick={() => setShowCart(true)}
          >
            <div className="sacola-info-esquerda">
              <span className="sacola-badge-qtd">{totalItensSacola}</span>
              <span className="sacola-texto-label">Ver Sacola</span>
            </div>
            <div className="sacola-info-direita">
              <span className="sacola-valor-total">{formatarValor(totalCart)}</span>
              <span className="sacola-seta">→</span>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}

export default Home;