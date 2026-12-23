'use strict';

const AGENT_ICONS = {
 Mic:['Microfone','M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v4 M8 22h8'],
 Volume2:['Volume','M3 9h4l5-4v14l-5-4H3z M16 9a4 4 0 0 1 0 6 M19 6a8 8 0 0 1 0 12'],
 AudioLines:['Ondas de áudio','M3 10v4 M7 7v10 M12 4v16 M17 7v10 M21 10v4'],
 Headphones:['Fones','M3 14v-3a9 9 0 0 1 18 0v3 M3 14h4v6H5a2 2 0 0 1-2-2z M21 14h-4v6h2a2 2 0 0 0 2-2z'],
 PenLine:['Escrita','m4 15 11-11 4 4L8 19H4z M4 22h16'],
 FileText:['Documento','M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6'],
 BookOpen:['Leitura','M12 5v15 M12 5C9 3 6 3 3 4v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1z'],
 Code:['Código','m8 6-6 6 6 6 m8-12 6 6-6 6 m-2-14-4 16'],
 Bot:['Robô','M4 8h16v12H4z M12 8V4 M9 4h3 M1 13h3 M20 13h3 M8 13h1 M15 13h1 M9 17h6'],
 Sparkles:['Criatividade','m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2z M20 2v4 M18 4h4'],
 GraduationCap:['Educação','m2 9 10-5 10 5-10 5z M6 11v5c3 4 9 4 12 0v-5 M22 9v7'],
 MessageCircle:['Conversa','M21 11a9 9 0 0 1-9 9H4l1.5-3.5A9 9 0 1 1 21 11z M8 11h8'],
 Languages:['Idiomas','M2 5h12 M8 3v2 M4 8c2 4 5 7 9 9 M12 5C11 11 8 15 3 18 M14 21l4-10 4 10 M15 18h6'],
 Eye:['Visão','M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0z'],
 Globe:['Globo','M22 12a10 10 0 1 0-20 0 10 10 0 1 0 20 0z M2 12h20 M12 2c-5 5-5 15 0 20 5-5 5-15 0-20z'],
 Camera:['Câmera','M3 7h5l2-3h4l2 3h5v13H3z M15 13a3 3 0 1 0-6 0 3 3 0 0 0 6 0z'],
 Radio:['Rádio','M3 10h18v10H3z M5 10l14-6 M8 15h4 M17 15h1 M17 17h1'],
 Music:['Música','M9 18V5l12-2v13 M9 18a3 2 0 1 0-6 0 3 2 0 0 0 6 0z M21 16a3 2 0 1 0-6 0 3 2 0 0 0 6 0z'],
 Terminal:['Terminal','M3 5h18v14H3z m4 4 3 3-3 3 M12 15h5'],
 Bookmark:['Marcador','M6 3h12v18l-6-4-6 4z'],
 Newspaper:['Jornal','M5 3h15v18H5z M5 7H2v11a3 3 0 0 0 3 3 M8 7h9 M8 11h3v4H8z M13 11h4 M13 15h4 M8 18h9'],
 Library:['Biblioteca','M3 3h4v18H3z M9 3h4v18H9z m7 1 4 16-4 1-4-16z'],
 Quote:['Citação','M3 11h6v6H3z m0 0c0-4 2-6 5-7 M15 11h6v6h-6z m0 0c0-4 2-6 5-7'],
 Keyboard:['Teclado','M2 6h20v12H2z M5 10h1 M9 10h1 M13 10h1 M17 10h1 M7 14h10'],
 Monitor:['Monitor','M3 4h18v12H3z M12 16v4 M8 20h8'],
 Cpu:['Processador','M6 6h12v12H6z M9 9h6v6H9z M9 3v3 M15 3v3 M9 18v3 M15 18v3 M3 9h3 M3 15h3 M18 9h3 M18 15h3'],
 Lightbulb:['Ideias','M8 16c0-2-3-3-3-7a7 7 0 0 1 14 0c0 4-3 5-3 7z M9 20h6'],
 Palette:['Arte','M12 3c-5 0-9 4-9 9 0 4 3 8 7 8 1 0 2-1 2-2 0-2 1-3 3-3h2c3 0 4-2 4-4 0-5-4-8-9-8z M7 11h.1 M10 7h.1 M15 7h.1 M17 11h.1'],
 Compass:['Exploração','M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z m4 6-3 5-5 3 3-5z'],
 Sigma:['Matemática','M18 4H5l7 8-7 8h13'],
 FlaskConical:['Ciência','M9 3h6 M10 3v6l-6 10a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2L14 9V3 M7 15h10'],
 Mail:['Mensagem','M3 5h18v14H3z m0 1 9 7 9-7'],
 Send:['Enviar','m3 3 18 9-18 9 4-9z M7 12h14'],
 Bell:['Avisos','M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 20a2 2 0 0 0 4 0'],
 Users:['Comunidade','M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M3 21v-2a7 7 0 0 1 14 0v2 M17 4a4 4 0 0 1 0 8 M19 15a5 5 0 0 1 2 4v2'],
 Search:['Pesquisa','M15 10a5 5 0 1 0-10 0 5 5 0 0 0 10 0z m-1.5 3.5 6 6'],
 Calendar:['Agenda','M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18 M7 14h2 M13 14h2 M7 17h2'],
 Heart:['Bem-estar','M12 20l-7.4-7.2a4.8 4.8 0 0 1 6.8-6.8l.6.6.6-.6a4.8 4.8 0 0 1 6.8 6.8z'],
 BarChart:['Análise de dados','M3 3v18h18 M8 17v-4 M13 17V9 M18 17V5'],
 Briefcase:['Trabalho','M3 7h18v13H3z M8 7V4h8v3 M3 12h18 M10 12v2h4v-2'],
};
function renderAgentIcon(container,id){
 if(container.dataset.renderedIcon===id&&container.firstChild)return;
 const path=id==='Plus'?'M12 5v14 M5 12h14':(Object.hasOwn(AGENT_ICONS,id)?AGENT_ICONS[id]:AGENT_ICONS.Bot)[1];
 const ns='http://www.w3.org/2000/svg',doc=container.ownerDocument;
 const icon=doc.createElementNS(ns,'svg'),shape=doc.createElementNS(ns,'path');
 icon.setAttribute('viewBox','0 0 24 24');
 icon.setAttribute('aria-hidden','true');
 shape.setAttribute('d',path);
 icon.append(shape);
 container.dataset.renderedIcon=id||'';
 container.replaceChildren(icon);
}
