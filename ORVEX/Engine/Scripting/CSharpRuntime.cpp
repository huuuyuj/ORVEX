#include "Engine/Scripting/CSharpRuntime.h"
#include "Engine/AI/NavMesh.h"
#include "Engine/Core/Logger.h"
#include "Engine/Physics/PhysicsWorld.h"
#include "Engine/Scene/Scene.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <sstream>

namespace Orvex {

namespace {

enum class TokKind {
    Ident, Number, String,
    LBrace, RBrace, LParen, RParen, LBracket, RBracket, Semi, Comma, Dot, Assign,
    Plus, Minus, Star, Slash, Percent, Bang,
    EqEq, NotEq, Lt, Gt, LtEq, GtEq, AndAnd, OrOr,
    PlusAssign, MinusAssign, PlusPlus, MinusMinus,
    Eof
};

struct Token {
    TokKind Kind = TokKind::Eof;
    std::string Text;
    double NumVal = 0.0;
    int Line = 1;
    int Col = 1;
};

std::vector<Token> TokenizeCSharp(const std::string& src) {
    std::vector<Token> out;
    int line = 1;
    int col = 1;
    const std::size_t n = src.size();

    for (std::size_t i = 0; i < n;) {
        const char c = src[i];
        if (c == '\n') { line++; col = 1; i++; continue; }
        if (std::isspace(static_cast<unsigned char>(c))) { col++; i++; continue; }
        if (c == '/' && i + 1 < n && src[i + 1] == '/') {
            while (i < n && src[i] != '\n') i++;
            continue;
        }
        if (c == '/' && i + 1 < n && src[i + 1] == '*') {
            i += 2; col += 2;
            while (i + 1 < n && !(src[i] == '*' && src[i + 1] == '/')) {
                if (src[i] == '\n') { line++; col = 1; } else col++;
                i++;
            }
            if (i + 1 < n) { i += 2; col += 2; }
            continue;
        }

        if (c == '"') {
            int startCol = col;
            i++; col++;
            std::string str;
            while (i < n && src[i] != '"') {
                if (src[i] == '\\' && i + 1 < n) {
                    i++; col++;
                    str.push_back(src[i] == 'n' ? '\n' : src[i]);
                } else {
                    str.push_back(src[i]);
                }
                i++; col++;
            }
            if (i < n) { i++; col++; }
            out.push_back({TokKind::String, str, 0.0, line, startCol});
            continue;
        }

        if (std::isdigit(static_cast<unsigned char>(c))) {
            int startCol = col;
            std::size_t start = i;
            bool hasDot = false;
            while (i < n && (std::isdigit(static_cast<unsigned char>(src[i])) || (!hasDot && src[i] == '.'))) {
                if (src[i] == '.') hasDot = true;
                i++; col++;
            }
            std::string numStr = src.substr(start, i - start);
            if (i < n && (src[i] == 'f' || src[i] == 'F' || src[i] == 'd')) { i++; col++; }
            double parsed = 0.0;
            try {
                if (!numStr.empty() && numStr != ".") parsed = std::stod(numStr);
            } catch (...) {
                parsed = 0.0;
            }
            out.push_back({TokKind::Number, numStr, parsed, line, startCol});
            continue;
        }

        if (std::isalpha(static_cast<unsigned char>(c)) || c == '_') {
            int startCol = col;
            std::size_t start = i;
            while (i < n && (std::isalnum(static_cast<unsigned char>(src[i])) || src[i] == '_')) {
                i++; col++;
            }
            out.push_back({TokKind::Ident, src.substr(start, i - start), 0.0, line, startCol});
            continue;
        }

        auto twoChar = [&](const char* sym, TokKind k) -> bool {
            if (i + 1 < n && src[i] == sym[0] && src[i + 1] == sym[1]) {
                out.push_back({k, std::string(sym, 2), 0.0, line, col});
                i += 2; col += 2;
                return true;
            }
            return false;
        };

        if (twoChar("==", TokKind::EqEq) || twoChar("!=", TokKind::NotEq) ||
            twoChar("<=", TokKind::LtEq) || twoChar(">=", TokKind::GtEq) ||
            twoChar("&&", TokKind::AndAnd) || twoChar("||", TokKind::OrOr) ||
            twoChar("+=", TokKind::PlusAssign) || twoChar("-=", TokKind::MinusAssign) ||
            twoChar("++", TokKind::PlusPlus) || twoChar("--", TokKind::MinusMinus)) {
            continue;
        }

        TokKind single = TokKind::Eof;
        switch (c) {
            case '{': single = TokKind::LBrace; break;
            case '}': single = TokKind::RBrace; break;
            case '(': single = TokKind::LParen; break;
            case ')': single = TokKind::RParen; break;
            case '[': single = TokKind::LBracket; break;
            case ']': single = TokKind::RBracket; break;
            case ';': single = TokKind::Semi; break;
            case ',': single = TokKind::Comma; break;
            case '.': single = TokKind::Dot; break;
            case '=': single = TokKind::Assign; break;
            case '+': single = TokKind::Plus; break;
            case '-': single = TokKind::Minus; break;
            case '*': single = TokKind::Star; break;
            case '/': single = TokKind::Slash; break;
            case '%': single = TokKind::Percent; break;
            case '!': single = TokKind::Bang; break;
            case '<': single = TokKind::Lt; break;
            case '>': single = TokKind::Gt; break;
            default: break;
        }
        if (single != TokKind::Eof) {
            out.push_back({single, std::string(1, c), 0.0, line, col});
        }
        i++; col++;
    }
    out.push_back({TokKind::Eof, "", 0.0, line, col});
    return out;
}

} // namespace

struct CSharpRuntime::AstNode {
    enum class Kind {
        Block, VarDecl, ExprStmt, If, While, For, Return,
        Literal, Ident, Binary, Unary, Assign, Member, Call, NewVec3
    };
    Kind NodeKind = Kind::Block;
    Token Tok;
    std::string Name;
    std::string Op;
    CSharpValue Lit;
    std::vector<std::shared_ptr<AstNode>> Children;
    std::shared_ptr<AstNode> Left;
    std::shared_ptr<AstNode> Right;
    std::shared_ptr<AstNode> Cond;
    std::shared_ptr<AstNode> Step;
    std::vector<std::string> ParamNames;
};

namespace {

class CSharpParser {
public:
    explicit CSharpParser(std::vector<Token> tokens) : m_Tokens(std::move(tokens)) {}

    std::vector<CSharpDiagnostic> Errors;
    std::string ClassName;
    std::vector<CSharpFieldDecl> Fields;
    std::unordered_map<std::string, std::shared_ptr<CSharpRuntime::AstNode>> Methods;

    void ParseScript() {
        while (!IsAtEnd()) {
            if (MatchIdent("using") || MatchIdent("namespace")) {
                if (Previous().Text == "using") {
                    SkipUntilSemi();
                    continue;
                }
                while (!IsAtEnd() && Peek().Kind != TokKind::LBrace) Advance();
                if (Peek().Kind == TokKind::LBrace) Advance();
                continue;
            }

            if (Peek().Kind == TokKind::RBrace) { Advance(); continue; }

            SkipModifiers();
            if (MatchIdent("class")) {
                if (Peek().Kind != TokKind::Ident) {
                    AddError(Peek(), "Expected class name after 'class'");
                    break;
                }
                ClassName = Advance().Text;
                // Optional `: OrvexBehaviour` or `: MonoBehaviour`
                while (!IsAtEnd() && Peek().Kind != TokKind::LBrace) Advance();
                if (Peek().Kind != TokKind::LBrace) {
                    AddError(Peek(), "Expected '{' to open class body");
                    break;
                }
                Advance();
                ParseClassMembers();
                break;
            }
            if (!IsAtEnd()) Advance();
        }
        if (ClassName.empty() && Errors.empty()) {
            AddError(Peek(), "No C# class declaration found");
        }
    }

private:
    std::vector<Token> m_Tokens;
    std::size_t m_Pos = 0;

    [[nodiscard]] bool IsAtEnd() const { return Peek().Kind == TokKind::Eof; }
    [[nodiscard]] const Token& Peek(std::size_t offset = 0) const {
        return m_Tokens[std::min(m_Pos + offset, m_Tokens.size() - 1)];
    }
    const Token& Previous() const { return m_Tokens[m_Pos > 0 ? m_Pos - 1 : 0]; }
    const Token& Advance() {
        if (!IsAtEnd()) m_Pos++;
        return Previous();
    }
    bool Match(TokKind k) {
        if (Peek().Kind == k) { Advance(); return true; }
        return false;
    }
    bool MatchIdent(const char* text) {
        if (Peek().Kind == TokKind::Ident && Peek().Text == text) { Advance(); return true; }
        return false;
    }
    void AddError(const Token& tok, const std::string& msg) {
        Errors.push_back({tok.Line, tok.Col, "", "Error", msg});
    }
    void SkipUntilSemi() {
        while (!IsAtEnd() && Peek().Kind != TokKind::Semi) Advance();
        Match(TokKind::Semi);
    }
    void SkipModifiers() {
        while (Peek().Kind == TokKind::Ident &&
               (Peek().Text == "public" || Peek().Text == "private" || Peek().Text == "protected" ||
                Peek().Text == "internal" || Peek().Text == "override" || Peek().Text == "virtual" ||
                Peek().Text == "static" || Peek().Text == "readonly" || Peek().Text == "sealed")) {
            Advance();
        }
    }

    void ParseClassMembers() {
        while (!IsAtEnd() && Peek().Kind != TokKind::RBrace) {
            bool hasSerializeAttr = false;
            while (Match(TokKind::LBracket)) {
                if (Peek().Kind == TokKind::Ident && Peek().Text == "SerializeField") {
                    hasSerializeAttr = true;
                }
                while (!IsAtEnd() && Peek().Kind != TokKind::RBracket) Advance();
                Match(TokKind::RBracket);
            }
            bool isPublic = false;
            while (Peek().Kind == TokKind::Ident &&
                   (Peek().Text == "public" || Peek().Text == "private" || Peek().Text == "protected" ||
                    Peek().Text == "internal" || Peek().Text == "override" || Peek().Text == "virtual" ||
                    Peek().Text == "static" || Peek().Text == "readonly" || Peek().Text == "sealed")) {
                if (Peek().Text == "public") isPublic = true;
                Advance();
            }
            if (Peek().Kind == TokKind::RBrace) break;
            if (Peek().Kind != TokKind::Ident) {
                AddError(Peek(), "Unexpected token inside class body: " + Peek().Text);
                Advance();
                continue;
            }
            std::string typeName = Advance().Text;
            if (Peek().Kind != TokKind::Ident) {
                AddError(Peek(), "Expected member name after type '" + typeName + "'");
                SkipUntilSemi();
                continue;
            }
            std::string memberName = Advance().Text;

            if (Match(TokKind::LParen)) {
                std::vector<std::string> paramNames;
                while (!IsAtEnd() && Peek().Kind != TokKind::RParen) {
                    if (Peek().Kind == TokKind::Ident && Peek(1).Kind == TokKind::Ident) {
                        Advance(); // param type
                        paramNames.push_back(Advance().Text);
                    } else {
                        Advance();
                    }
                    Match(TokKind::Comma);
                }
                if (!Match(TokKind::RParen)) AddError(Peek(), "Expected ')' after parameter list");
                auto body = ParseBlock();
                body->ParamNames = std::move(paramNames);
                Methods[memberName] = body;
            } else {
                CSharpFieldDecl decl;
                decl.TypeName = typeName;
                decl.Name = memberName;
                decl.SerializedField = hasSerializeAttr || isPublic;
                if (Match(TokKind::Assign)) {
                    auto initExpr = ParseExpression();
                    if (initExpr->NodeKind == CSharpRuntime::AstNode::Kind::Literal) {
                        decl.DefaultValue = initExpr->Lit;
                    } else if (initExpr->NodeKind == CSharpRuntime::AstNode::Kind::NewVec3) {
                        float x = initExpr->Children.size() > 0 ? static_cast<float>(initExpr->Children[0]->Lit.Num) : 0.0f;
                        float y = initExpr->Children.size() > 1 ? static_cast<float>(initExpr->Children[1]->Lit.Num) : 0.0f;
                        float z = initExpr->Children.size() > 2 ? static_cast<float>(initExpr->Children[2]->Lit.Num) : 0.0f;
                        decl.DefaultValue = CSharpValue::FromVec3({x, y, z});
                    }
                }
                Match(TokKind::Semi);
                Fields.push_back(std::move(decl));
            }
        }
        Match(TokKind::RBrace);
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParseBlock() {
        auto block = std::make_shared<CSharpRuntime::AstNode>();
        block->NodeKind = CSharpRuntime::AstNode::Kind::Block;
        if (!Match(TokKind::LBrace)) {
            AddError(Peek(), "Expected '{' for block");
            return block;
        }
        while (!IsAtEnd() && Peek().Kind != TokKind::RBrace) {
            block->Children.push_back(ParseStatement());
        }
        if (!Match(TokKind::RBrace)) {
            AddError(Peek(), "Expected '}' to close block");
        }
        return block;
    }

    bool IsTypeKeyword(const Token& t) const {
        return t.Kind == TokKind::Ident &&
               (t.Text == "float" || t.Text == "double" || t.Text == "int" ||
                t.Text == "bool" || t.Text == "string" || t.Text == "var" ||
                t.Text == "Vector3");
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParseStatement() {
        if (Peek().Kind == TokKind::LBrace) return ParseBlock();

        if (MatchIdent("if")) {
            auto node = std::make_shared<CSharpRuntime::AstNode>();
            node->NodeKind = CSharpRuntime::AstNode::Kind::If;
            Match(TokKind::LParen);
            node->Cond = ParseExpression();
            Match(TokKind::RParen);
            node->Left = ParseStatement();
            if (MatchIdent("else")) node->Right = ParseStatement();
            return node;
        }

        if (MatchIdent("while")) {
            auto node = std::make_shared<CSharpRuntime::AstNode>();
            node->NodeKind = CSharpRuntime::AstNode::Kind::While;
            Match(TokKind::LParen);
            node->Cond = ParseExpression();
            Match(TokKind::RParen);
            node->Left = ParseStatement();
            return node;
        }

        if (MatchIdent("for")) {
            auto node = std::make_shared<CSharpRuntime::AstNode>();
            node->NodeKind = CSharpRuntime::AstNode::Kind::For;
            Match(TokKind::LParen);
            if (Peek().Kind != TokKind::Semi) {
                if (IsTypeKeyword(Peek()) && Peek(1).Kind == TokKind::Ident) {
                    Advance();
                    auto initVar = std::make_shared<CSharpRuntime::AstNode>();
                    initVar->NodeKind = CSharpRuntime::AstNode::Kind::VarDecl;
                    initVar->Name = Advance().Text;
                    if (Match(TokKind::Assign)) initVar->Left = ParseExpression();
                    node->Right = initVar;
                } else {
                    auto initExpr = std::make_shared<CSharpRuntime::AstNode>();
                    initExpr->NodeKind = CSharpRuntime::AstNode::Kind::ExprStmt;
                    initExpr->Left = ParseExpression();
                    node->Right = initExpr;
                }
            }
            Match(TokKind::Semi);
            if (Peek().Kind != TokKind::Semi) node->Cond = ParseExpression();
            Match(TokKind::Semi);
            if (Peek().Kind != TokKind::RParen) node->Step = ParseExpression();
            Match(TokKind::RParen);
            node->Left = ParseStatement();
            return node;
        }

        if (MatchIdent("return")) {
            auto node = std::make_shared<CSharpRuntime::AstNode>();
            node->NodeKind = CSharpRuntime::AstNode::Kind::Return;
            if (Peek().Kind != TokKind::Semi) node->Left = ParseExpression();
            Match(TokKind::Semi);
            return node;
        }

        if (IsTypeKeyword(Peek()) && Peek(1).Kind == TokKind::Ident) {
            Advance(); // type
            auto node = std::make_shared<CSharpRuntime::AstNode>();
            node->NodeKind = CSharpRuntime::AstNode::Kind::VarDecl;
            node->Name = Advance().Text;
            if (Match(TokKind::Assign)) node->Left = ParseExpression();
            Match(TokKind::Semi);
            return node;
        }

        auto stmt = std::make_shared<CSharpRuntime::AstNode>();
        stmt->NodeKind = CSharpRuntime::AstNode::Kind::ExprStmt;
        stmt->Left = ParseExpression();
        Match(TokKind::Semi);
        return stmt;
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParseExpression() { return ParseAssign(); }

    std::shared_ptr<CSharpRuntime::AstNode> ParseAssign() {
        auto left = ParseOr();
        if (Match(TokKind::Assign) || Match(TokKind::PlusAssign) || Match(TokKind::MinusAssign)) {
            Token op = Previous();
            auto node = std::make_shared<CSharpRuntime::AstNode>();
            node->NodeKind = CSharpRuntime::AstNode::Kind::Assign;
            node->Op = op.Text;
            node->Left = left;
            node->Right = ParseAssign();
            return node;
        }
        return left;
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParseOr() {
        auto left = ParseAnd();
        while (Match(TokKind::OrOr)) {
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Binary;
            n->Op = "||"; n->Left = left; n->Right = ParseAnd();
            left = n;
        }
        return left;
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParseAnd() {
        auto left = ParseEquality();
        while (Match(TokKind::AndAnd)) {
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Binary;
            n->Op = "&&"; n->Left = left; n->Right = ParseEquality();
            left = n;
        }
        return left;
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParseEquality() {
        auto left = ParseComparison();
        while (Match(TokKind::EqEq) || Match(TokKind::NotEq)) {
            Token op = Previous();
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Binary;
            n->Op = op.Text; n->Left = left; n->Right = ParseComparison();
            left = n;
        }
        return left;
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParseComparison() {
        auto left = ParseTerm();
        while (Match(TokKind::Lt) || Match(TokKind::Gt) || Match(TokKind::LtEq) || Match(TokKind::GtEq)) {
            Token op = Previous();
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Binary;
            n->Op = op.Text; n->Left = left; n->Right = ParseTerm();
            left = n;
        }
        return left;
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParseTerm() {
        auto left = ParseFactor();
        while (Match(TokKind::Plus) || Match(TokKind::Minus)) {
            Token op = Previous();
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Binary;
            n->Op = op.Text; n->Left = left; n->Right = ParseFactor();
            left = n;
        }
        return left;
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParseFactor() {
        auto left = ParseUnary();
        while (Match(TokKind::Star) || Match(TokKind::Slash) || Match(TokKind::Percent)) {
            Token op = Previous();
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Binary;
            n->Op = op.Text; n->Left = left; n->Right = ParseUnary();
            left = n;
        }
        return left;
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParseUnary() {
        if (Match(TokKind::Minus) || Match(TokKind::Bang)) {
            Token op = Previous();
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Unary;
            n->Op = op.Text; n->Left = ParseUnary();
            return n;
        }
        return ParsePostfix();
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParsePostfix() {
        auto expr = ParsePrimary();
        while (true) {
            if (Match(TokKind::Dot)) {
                auto mem = std::make_shared<CSharpRuntime::AstNode>();
                mem->NodeKind = CSharpRuntime::AstNode::Kind::Member;
                mem->Left = expr;
                if (Peek().Kind == TokKind::Ident) mem->Name = Advance().Text;
                expr = mem;
            } else if (Match(TokKind::LParen)) {
                auto call = std::make_shared<CSharpRuntime::AstNode>();
                call->NodeKind = CSharpRuntime::AstNode::Kind::Call;
                call->Left = expr;
                while (!IsAtEnd() && Peek().Kind != TokKind::RParen) {
                    call->Children.push_back(ParseExpression());
                    if (!Match(TokKind::Comma)) break;
                }
                Match(TokKind::RParen);
                expr = call;
            } else {
                break;
            }
        }
        return expr;
    }

    std::shared_ptr<CSharpRuntime::AstNode> ParsePrimary() {
        if (Match(TokKind::Number)) {
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Literal;
            n->Lit = CSharpValue::FromNumber(Previous().NumVal);
            return n;
        }
        if (Match(TokKind::String)) {
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Literal;
            n->Lit = CSharpValue::FromString(Previous().Text);
            return n;
        }
        if (MatchIdent("true") || MatchIdent("false")) {
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Literal;
            n->Lit = CSharpValue::FromBool(Previous().Text == "true");
            return n;
        }
        if (MatchIdent("new")) {
            std::string typeName = (Peek().Kind == TokKind::Ident) ? Advance().Text : "";
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::NewVec3;
            n->Name = typeName;
            Match(TokKind::LParen);
            while (!IsAtEnd() && Peek().Kind != TokKind::RParen) {
                n->Children.push_back(ParseExpression());
                if (!Match(TokKind::Comma)) break;
            }
            Match(TokKind::RParen);
            return n;
        }
        if (Match(TokKind::LParen)) {
            auto inner = ParseExpression();
            Match(TokKind::RParen);
            return inner;
        }
        if (Match(TokKind::Ident)) {
            auto n = std::make_shared<CSharpRuntime::AstNode>();
            n->NodeKind = CSharpRuntime::AstNode::Kind::Ident;
            n->Name = Previous().Text;
            return n;
        }
        auto fallback = std::make_shared<CSharpRuntime::AstNode>();
        fallback->NodeKind = CSharpRuntime::AstNode::Kind::Literal;
        return fallback;
    }
};

KeyCode KeyNameToCode(const std::string& keyName) {
    if (keyName == "W") return KeyCode::W;
    if (keyName == "A") return KeyCode::A;
    if (keyName == "S") return KeyCode::S;
    if (keyName == "D") return KeyCode::D;
    if (keyName == "Q") return KeyCode::Q;
    if (keyName == "E") return KeyCode::E;
    if (keyName == "Space") return KeyCode::Space;
    if (keyName == "LeftShift") return KeyCode::LeftShift;
    return KeyCode::Unknown;
}

std::string FlattenMemberPath(const std::shared_ptr<CSharpRuntime::AstNode>& node) {
    if (!node) return "";
    if (node->NodeKind == CSharpRuntime::AstNode::Kind::Ident) return node->Name;
    if (node->NodeKind == CSharpRuntime::AstNode::Kind::Member) {
        return FlattenMemberPath(node->Left) + "." + node->Name;
    }
    return "";
}

} // namespace

CSharpRuntime::~CSharpRuntime() {
    if (m_HasManagedCallbacks && m_ManagedCallbacks.OnScriptAssemblyUnload) {
        m_ManagedCallbacks.OnScriptAssemblyUnload();
    }
    m_HostFxr.Shutdown();
}

void CSharpRuntime::AttachManagedCallbacks(const OrvexManagedHostCallbacks& callbacks) {
    m_ManagedCallbacks = callbacks;
    m_HasManagedCallbacks = true;
}

HostFxrInitResult CSharpRuntime::InitializeDotNetHost(const std::string& hostfxrLibraryPath,
                                                      const std::string& runtimeConfigPath) {
    return m_HostFxr.Initialize(hostfxrLibraryPath, runtimeConfigPath);
}

bool CSharpRuntime::HotReloadManagedAssembly(const std::string& assemblyPath, Scene& scene) {
    // Capture serialized instance snapshots prior to unloading collectible AssemblyLoadContext
    struct SnapshotEntry {
        uint64_t EntityId;
        std::string ClassName;
        std::string Json;
    };
    std::vector<SnapshotEntry> snapshots;
    for (const auto& [entId, entity] : scene.GetAllEntities()) {
        if (!entity.Script || !entity.Script->Enabled) continue;
        snapshots.push_back({
            entId,
            entity.Script->ClassName,
            CaptureSerializedFieldsSnapshotJson(UUID(entId), entity.Script->ClassName),
        });
    }

    if (m_HasManagedCallbacks && m_ManagedCallbacks.OnScriptAssemblyUnload) {
        m_ManagedCallbacks.OnScriptAssemblyUnload();
    }
    if (m_HasManagedCallbacks && m_ManagedCallbacks.OnScriptAssemblyInit) {
        m_ManagedCallbacks.OnScriptAssemblyInit(assemblyPath.c_str(), true);
    }

    m_LoadedAssemblyPath = assemblyPath;
    m_HotReloadGeneration += 1;

    for (const auto& snap : snapshots) {
        RestoreSerializedFieldsSnapshotJson(UUID(snap.EntityId), snap.ClassName, snap.Json);
    }
    return m_HasManagedCallbacks || m_HostFxr.IsInitialized();
}

std::string CSharpRuntime::CaptureSerializedFieldsSnapshotJson(UUID entityId, const std::string& className) const {
    if (m_HasManagedCallbacks && m_ManagedCallbacks.OnCaptureInstanceFieldsJson) {
        const char* managedJson = m_ManagedCallbacks.OnCaptureInstanceFieldsJson(entityId.Value(), className.c_str());
        if (managedJson && managedJson[0] != '\0') return std::string(managedJson);
    }
    const auto entIt = m_Instances.find(entityId.Value());
    if (entIt == m_Instances.end()) return "{}";
    const auto clsIt = entIt->second.find(className);
    if (clsIt == entIt->second.end()) return "{}";

    std::ostringstream os;
    os << "{";
    bool first = true;
    for (const auto& [k, v] : clsIt->second.Fields) {
        if (!first) os << ",";
        first = false;
        os << "\"" << k << "\":";
        if (v.Type == CSharpValue::Kind::String) {
            os << "\"" << v.Str << "\"";
        } else if (v.Type == CSharpValue::Kind::Bool) {
            os << (v.Flag ? "true" : "false");
        } else {
            os << v.Num;
        }
    }
    os << "}";
    return os.str();
}

bool CSharpRuntime::RestoreSerializedFieldsSnapshotJson(UUID entityId, const std::string& className, const std::string& snapshotJson) {
    if (snapshotJson.empty() || snapshotJson == "{}") return false;
    if (m_HasManagedCallbacks && m_ManagedCallbacks.OnRestoreInstanceFieldsJson) {
        m_ManagedCallbacks.OnRestoreInstanceFieldsJson(entityId.Value(), className.c_str(), snapshotJson.c_str());
    }
    auto& inst = m_Instances[entityId.Value()][className];
    // Lightweight deterministic parser for flat key:value snapshot JSON
    std::size_t pos = 0;
    while ((pos = snapshotJson.find('"', pos)) != std::string::npos) {
        std::size_t keyEnd = snapshotJson.find('"', pos + 1);
        if (keyEnd == std::string::npos) break;
        std::string key = snapshotJson.substr(pos + 1, keyEnd - pos - 1);
        std::size_t colon = snapshotJson.find(':', keyEnd);
        if (colon == std::string::npos) break;
        std::size_t valStart = snapshotJson.find_first_not_of(" \t\r\n", colon + 1);
        if (valStart == std::string::npos) break;
        if (snapshotJson[valStart] == '"') {
            std::size_t valEnd = snapshotJson.find('"', valStart + 1);
            if (valEnd == std::string::npos) break;
            inst.Fields[key] = CSharpValue::FromString(snapshotJson.substr(valStart + 1, valEnd - valStart - 1));
            pos = valEnd + 1;
        } else {
            std::size_t valEnd = snapshotJson.find_first_of(",}", valStart);
            std::string raw = snapshotJson.substr(valStart, valEnd == std::string::npos ? std::string::npos : valEnd - valStart);
            if (raw.find("true") != std::string::npos) inst.Fields[key] = CSharpValue::FromBool(true);
            else if (raw.find("false") != std::string::npos) inst.Fields[key] = CSharpValue::FromBool(false);
            else {
                try {
                    inst.Fields[key] = CSharpValue::FromNumber(std::stod(raw));
                } catch (...) {}
            }
            pos = (valEnd == std::string::npos) ? snapshotJson.size() : valEnd + 1;
        }
    }
    return true;
}

CSharpCompileResult CSharpRuntime::CompileScriptSource(const std::string& sourceCode) {
    return CompileScriptSource("Script.cs", sourceCode);
}

CSharpCompileResult CSharpRuntime::CompileScriptSource(const std::string& filename, const std::string& sourceCode) {
    CSharpCompileResult res;
    res.TargetFramework = "net10.0";
    auto tokens = TokenizeCSharp(sourceCode);
    CSharpParser parser(std::move(tokens));
    parser.ParseScript();

    res.ClassName = parser.ClassName;
    res.Diagnostics = std::move(parser.Errors);
    for (auto& d : res.Diagnostics) {
        d.FileName = filename;
    }
    if (!res.Diagnostics.empty() || parser.ClassName.empty()) {
        res.Success = false;
        return res;
    }

    CompiledClass cls;
    cls.ClassName = parser.ClassName;
    cls.Fields = std::move(parser.Fields);
    cls.Methods = std::move(parser.Methods);
    m_Classes[cls.ClassName] = std::move(cls);

    res.Success = true;
    return res;
}

CSharpCompileResult CSharpRuntime::HotReloadScriptSource(const std::string& filename, const std::string& sourceCode) {
    // Preserve live instance field values for variables that still exist after recompilation
    const auto savedInstances = m_Instances;
    const auto res = CompileScriptSource(filename, sourceCode);
    if (!res.Success) return res;

    m_HotReloadGeneration += 1;
    const auto clsIt = m_Classes.find(res.ClassName);
    if (clsIt != m_Classes.end()) {
        for (const auto& [entId, byClass] : savedInstances) {
            const auto instIt = byClass.find(res.ClassName);
            if (instIt == byClass.end()) continue;
            auto& liveInst = m_Instances[entId][res.ClassName];
            liveInst.Awoken = instIt->second.Awoken;
            liveInst.Started = instIt->second.Started;
            for (const auto& f : clsIt->second.Fields) {
                const auto oldFieldIt = instIt->second.Fields.find(f.Name);
                liveInst.Fields[f.Name] = (oldFieldIt != instIt->second.Fields.end()) ? oldFieldIt->second : f.DefaultValue;
            }
        }
    }
    return res;
}

void CSharpRuntime::UnloadClass(const std::string& className) {
    m_Classes.erase(className);
    for (auto& [id, byClass] : m_Instances) {
        byClass.erase(className);
    }
}

void CSharpRuntime::ResetInstances() {
    m_Instances.clear();
    m_EventHistory.clear();
    m_EventLog.clear();
    m_LastHitBreakpointLine = 0;
}

void CSharpRuntime::SetBreakpoint(const std::string& className, int line) {
    auto& lines = m_Breakpoints[className];
    if (std::find(lines.begin(), lines.end(), line) == lines.end()) {
        lines.push_back(line);
    }
}

void CSharpRuntime::ClearBreakpoints() {
    m_Breakpoints.clear();
    m_LastHitBreakpointLine = 0;
}

std::unordered_map<std::string, CSharpValue> CSharpRuntime::InspectInstanceFields(UUID entityId, const std::string& className) const {
    const auto entIt = m_Instances.find(entityId.Value());
    if (entIt == m_Instances.end()) return {};
    const auto clsIt = entIt->second.find(className);
    if (clsIt == entIt->second.end()) return {};
    return clsIt->second.Fields;
}

bool CSharpRuntime::HasCompiledClass(const std::string& className) const {
    return m_Classes.find(className) != m_Classes.end();
}

std::vector<std::string> CSharpRuntime::GetCompiledClasses() const {
    std::vector<std::string> out;
    out.reserve(m_Classes.size());
    for (const auto& [name, _] : m_Classes) {
        out.push_back(name);
    }
    std::sort(out.begin(), out.end());
    return out;
}

std::vector<CSharpFieldDecl> CSharpRuntime::GetSerializedFields(const std::string& className) const {
    std::vector<CSharpFieldDecl> out;
    const auto it = m_Classes.find(className);
    if (it == m_Classes.end()) return out;
    for (const auto& f : it->second.Fields) {
        if (f.SerializedField) out.push_back(f);
    }
    return out;
}

void CSharpRuntime::EmitEvent(const std::string& eventName, const CSharpValue& payload) {
    m_EventHistory[eventName].push_back(payload);
    m_EventLog.push_back(eventName + ":" + (payload.Type == CSharpValue::Kind::String ? payload.Str : std::to_string(payload.Num)));
}

std::size_t CSharpRuntime::GetEmittedEventCount(const std::string& eventName) const {
    const auto it = m_EventHistory.find(eventName);
    return it == m_EventHistory.end() ? 0 : it->second.size();
}

void CSharpRuntime::InvokeLifecycle(Scene& scene,
                                    UUID entityId,
                                    const std::string& className,
                                    const std::string& methodName,
                                    const Input* input,
                                    float deltaTime,
                                    double elapsedTime,
                                    const CSharpCollisionInfo* collision) {
    const auto clsIt = m_Classes.find(className);
    if (clsIt == m_Classes.end()) return;
    EntityData* entity = scene.FindEntityData(entityId);
    if (!entity) return;

    auto& inst = m_Instances[entityId.Value()][className];
    if (!inst.Awoken) {
        for (const auto& f : clsIt->second.Fields) {
            inst.Fields[f.Name] = f.DefaultValue;
        }
        if (entity->Script) {
            if (inst.Fields.count("speed")) inst.Fields["speed"] = CSharpValue::FromNumber(entity->Script->Speed);
            if (inst.Fields.count("amplitude")) inst.Fields["amplitude"] = CSharpValue::FromNumber(entity->Script->Amplitude);
        }
        inst.Awoken = true;
        if (methodName != "OnAwake" && clsIt->second.Methods.count("OnAwake")) {
            InvokeLifecycle(scene, entityId, className, "OnAwake", input, deltaTime, elapsedTime, collision);
        }
    }
    if (!inst.Started) {
        inst.Started = true;
        if (methodName != "OnStart" && clsIt->second.Methods.count("OnStart")) {
            InvokeLifecycle(scene, entityId, className, "OnStart", input, deltaTime, elapsedTime, collision);
        }
    }

    const auto methIt = clsIt->second.Methods.find(methodName);
    if (methIt == clsIt->second.Methods.end()) return;

    std::unordered_map<std::string, CSharpValue> locals;
    if (!methIt->second->ParamNames.empty()) {
        if (collision) {
            locals[methIt->second->ParamNames[0]] = CSharpValue::FromString(collision->OtherEntityName);
        } else {
            locals[methIt->second->ParamNames[0]] = CSharpValue::FromNumber(deltaTime);
        }
    }

    bool returned = false;
    std::function<CSharpValue(const std::shared_ptr<AstNode>&)> evalExpr;
    std::function<void(const std::shared_ptr<AstNode>&)> execStmt;

    evalExpr = [&](const std::shared_ptr<AstNode>& node) -> CSharpValue {
        if (!node) return {};
        switch (node->NodeKind) {
            case AstNode::Kind::Literal:
                return node->Lit;
            case AstNode::Kind::NewVec3: {
                float x = node->Children.size() > 0 ? static_cast<float>(evalExpr(node->Children[0]).Num) : 0.0f;
                float y = node->Children.size() > 1 ? static_cast<float>(evalExpr(node->Children[1]).Num) : 0.0f;
                float z = node->Children.size() > 2 ? static_cast<float>(evalExpr(node->Children[2]).Num) : 0.0f;
                return CSharpValue::FromVec3({x, y, z});
            }
            case AstNode::Kind::Ident: {
                if (auto it = locals.find(node->Name); it != locals.end()) return it->second;
                if (auto it = inst.Fields.find(node->Name); it != inst.Fields.end()) return it->second;
                return {};
            }
            case AstNode::Kind::Member: {
                const std::string path = FlattenMemberPath(node);
                if (path == "Time.DeltaTime") return CSharpValue::FromNumber(deltaTime);
                if (path == "Time.ElapsedTime") return CSharpValue::FromNumber(elapsedTime);
                if (path == "Transform.Position") return CSharpValue::FromVec3(entity->Transform.Position);
                if (path == "Transform.Position.x") return CSharpValue::FromNumber(entity->Transform.Position.x);
                if (path == "Transform.Position.y") return CSharpValue::FromNumber(entity->Transform.Position.y);
                if (path == "Transform.Position.z") return CSharpValue::FromNumber(entity->Transform.Position.z);
                if (path == "Transform.Rotation") return CSharpValue::FromVec3(entity->Transform.RotationEulerDeg);
                if (path == "Rigidbody.Velocity" && entity->Rigidbody) return CSharpValue::FromVec3(entity->Rigidbody->Velocity);
                return {};
            }
            case AstNode::Kind::Unary: {
                const auto v = evalExpr(node->Left);
                if (node->Op == "-") {
                    if (v.Type == CSharpValue::Kind::Vec3) return CSharpValue::FromVec3(-v.Vec);
                    return CSharpValue::FromNumber(-v.Num);
                }
                if (node->Op == "!") return CSharpValue::FromBool(!v.Flag && v.Num == 0.0);
                return v;
            }
            case AstNode::Kind::Binary: {
                const auto a = evalExpr(node->Left);
                const auto b = evalExpr(node->Right);
                if (a.Type == CSharpValue::Kind::Vec3 && b.Type == CSharpValue::Kind::Vec3) {
                    if (node->Op == "+") return CSharpValue::FromVec3(a.Vec + b.Vec);
                    if (node->Op == "-") return CSharpValue::FromVec3(a.Vec - b.Vec);
                }
                if (a.Type == CSharpValue::Kind::Vec3 && b.Type == CSharpValue::Kind::Number && node->Op == "*") {
                    return CSharpValue::FromVec3(a.Vec * static_cast<float>(b.Num));
                }
                if (node->Op == "+") {
                    if (a.Type == CSharpValue::Kind::String || b.Type == CSharpValue::Kind::String) {
                        const auto toStr = [](const CSharpValue& x) {
                            if (x.Type == CSharpValue::Kind::String) return x.Str;
                            std::ostringstream os; os << x.Num; return os.str();
                        };
                        return CSharpValue::FromString(toStr(a) + toStr(b));
                    }
                    return CSharpValue::FromNumber(a.Num + b.Num);
                }
                if (node->Op == "-") return CSharpValue::FromNumber(a.Num - b.Num);
                if (node->Op == "*") return CSharpValue::FromNumber(a.Num * b.Num);
                if (node->Op == "/") return CSharpValue::FromNumber(std::abs(b.Num) > 1e-8 ? a.Num / b.Num : 0.0);
                if (node->Op == "<") return CSharpValue::FromBool(a.Num < b.Num);
                if (node->Op == ">") return CSharpValue::FromBool(a.Num > b.Num);
                if (node->Op == "<=") return CSharpValue::FromBool(a.Num <= b.Num);
                if (node->Op == ">=") return CSharpValue::FromBool(a.Num >= b.Num);
                if (node->Op == "==") return CSharpValue::FromBool(std::abs(a.Num - b.Num) < 1e-5 && a.Str == b.Str);
                if (node->Op == "!=") return CSharpValue::FromBool(std::abs(a.Num - b.Num) >= 1e-5 || a.Str != b.Str);
                if (node->Op == "&&") return CSharpValue::FromBool((a.Flag || a.Num != 0.0) && (b.Flag || b.Num != 0.0));
                if (node->Op == "||") return CSharpValue::FromBool((a.Flag || a.Num != 0.0) || (b.Flag || b.Num != 0.0));
                return {};
            }
            case AstNode::Kind::Assign: {
                const auto val = evalExpr(node->Right);
                const std::string targetPath = FlattenMemberPath(node->Left);
                if (targetPath == "Transform.Position" && val.Type == CSharpValue::Kind::Vec3) {
                    if (node->Op == "+=") entity->Transform.Position += val.Vec;
                    else if (node->Op == "-=") entity->Transform.Position -= val.Vec;
                    else entity->Transform.Position = val.Vec;
                    return CSharpValue::FromVec3(entity->Transform.Position);
                }
                if (targetPath == "Rigidbody.Velocity" && entity->Rigidbody && val.Type == CSharpValue::Kind::Vec3) {
                    if (node->Op == "+=") entity->Rigidbody->Velocity += val.Vec;
                    else if (node->Op == "-=") entity->Rigidbody->Velocity -= val.Vec;
                    else entity->Rigidbody->Velocity = val.Vec;
                    return CSharpValue::FromVec3(entity->Rigidbody->Velocity);
                }
                if (node->Left && node->Left->NodeKind == AstNode::Kind::Ident) {
                    const std::string& nm = node->Left->Name;
                    auto& slot = locals.count(nm) ? locals[nm] : inst.Fields[nm];
                    if (node->Op == "+=") slot.Num += val.Num;
                    else if (node->Op == "-=") slot.Num -= val.Num;
                    else slot = val;
                    return slot;
                }
                return val;
            }
            case AstNode::Kind::Call: {
                const std::string fn = FlattenMemberPath(node->Left);
                std::vector<CSharpValue> args;
                args.reserve(node->Children.size());
                for (const auto& c : node->Children) args.push_back(evalExpr(c));

                auto argNum = [&](std::size_t idx, float fb = 0.0f) {
                    return idx < args.size() ? static_cast<float>(args[idx].Num) : fb;
                };

                if (fn == "Transform.Translate") {
                    entity->Transform.Position += glm::vec3(argNum(0), argNum(1), argNum(2));
                } else if (fn == "Transform.Rotate") {
                    entity->Transform.RotationEulerDeg += glm::vec3(argNum(0), argNum(1), argNum(2));
                } else if (fn == "Rigidbody.AddForce" && entity->Rigidbody) {
                    const float invM = 1.0f / std::max(0.05f, entity->Rigidbody->Mass);
                    entity->Rigidbody->Velocity += glm::vec3(argNum(0), argNum(1), argNum(2)) * invM;
                } else if (fn == "Animator.Play" && entity->Animator && !args.empty()) {
                    entity->Animator->CurrentState = args[0].Str;
                    entity->Animator->Playing = true;
                } else if (fn == "Animator.SetBlend" && entity->Animator) {
                    entity->Animator->BlendWeight = std::clamp(argNum(0), 0.0f, 1.0f);
                } else if (fn == "Animator.SetTrigger" && entity->Animator && !args.empty()) {
                    const std::string& trig = args[0].Str;
                    for (const auto& tr : entity->Animator->Transitions) {
                        if (tr.FromState == entity->Animator->CurrentState && tr.ConditionParam == trig && tr.Operator == "trigger") {
                            entity->Animator->CurrentState = tr.ToState;
                            entity->Animator->Playing = true;
                            break;
                        }
                    }
                    if (entity->Animator->Transitions.empty()) {
                        entity->Animator->CurrentState = trig;
                        entity->Animator->Playing = true;
                    }
                } else if (fn == "Animator.SetFloat" && entity->Animator && args.size() >= 2) {
                    const std::string& param = args[0].Str;
                    const float val = argNum(1);
                    if (param == "speed" || param == "Speed") {
                        entity->Animator->Speed = val;
                    } else {
                        entity->Animator->BlendParamX = val;
                        entity->Animator->BlendWeight = std::clamp(val, 0.0f, 1.0f);
                    }
                    for (const auto& tr : entity->Animator->Transitions) {
                        if (tr.FromState != entity->Animator->CurrentState || tr.ConditionParam != param) continue;
                        const bool hit = (tr.Operator == ">" && val > tr.Threshold) ||
                                         (tr.Operator == "<" && val < tr.Threshold) ||
                                         (tr.Operator == "==" && std::abs(val - tr.Threshold) < 1e-3f);
                        if (hit) {
                            entity->Animator->CurrentState = tr.ToState;
                            entity->Animator->Playing = true;
                            break;
                        }
                    }
                } else if (fn == "NavMeshAgent.SetDestination" && entity->NavMeshAgent) {
                    glm::vec3 dest{0.0f};
                    if (!args.empty() && args[0].Type == CSharpValue::Kind::Vec3) {
                        dest = args[0].Vec;
                    } else {
                        dest = glm::vec3(argNum(0), argNum(1), argNum(2));
                    }
                    NavMeshSystem::SetAgentDestination(scene, entityId, dest);
                } else if (fn == "UI.SetText" && !args.empty()) {
                    if (args.size() >= 2) {
                        if (EntityData* uiTarget = scene.FindEntityByName(args[0].Str); uiTarget && uiTarget->UIElement) {
                            uiTarget->UIElement->Text = args[1].Type == CSharpValue::Kind::String ? args[1].Str : std::to_string(args[1].Num);
                        }
                    } else if (entity->UIElement) {
                        entity->UIElement->Text = args[0].Type == CSharpValue::Kind::String ? args[0].Str : std::to_string(args[0].Num);
                    }
                } else if (fn == "UI.SetProgress" && !args.empty()) {
                    if (args.size() >= 2) {
                        if (EntityData* uiTarget = scene.FindEntityByName(args[0].Str); uiTarget && uiTarget->UIElement) {
                            uiTarget->UIElement->Progress = std::clamp(argNum(1, 1.0f), 0.0f, 1.0f);
                        }
                    } else if (entity->UIElement) {
                        entity->UIElement->Progress = std::clamp(argNum(0, 1.0f), 0.0f, 1.0f);
                    }
                } else if (fn == "Object.Destroy") {
                    if (!args.empty() && args[0].Type == CSharpValue::Kind::String && !args[0].Str.empty()) {
                        if (EntityData* target = scene.FindEntityByName(args[0].Str)) {
                            EmitEvent("Object.Destroy", CSharpValue::FromString(target->Id.ToString()));
                        }
                    } else {
                        EmitEvent("Object.Destroy", CSharpValue::FromString(entityId.ToString()));
                    }
                } else if (fn == "Prefab.Instantiate" && !args.empty()) {
                    const std::string prefabName = args[0].Str;
                    const glm::vec3 spawnPos = args.size() > 1 && args[1].Type == CSharpValue::Kind::Vec3 ? args[1].Vec : entity->Transform.Position;
                    Entity spawned = scene.CreateEntity(prefabName);
                    spawned.Transform().Position = spawnPos;
                    EmitEvent("Prefab.Instantiate", CSharpValue::FromString(prefabName));
                } else if (fn == "AudioSource.Play" && entity->AudioSource) {
                    entity->AudioSource->Enabled = true;
                    entity->AudioSource->PlayOnAwake = true;
                } else if (fn == "VideoPlayer.Play" && entity->VideoPlayer) {
                    entity->VideoPlayer->Playing = true;
                } else if (fn == "VideoPlayer.Pause" && entity->VideoPlayer) {
                    entity->VideoPlayer->Playing = false;
                } else if (fn == "Lighting.SetTimeOfDay") {
                    scene.GetEnvironmentMutable().TimeOfDayHours = std::fmod(std::max(0.0f, argNum(0, 12.0f)), 24.0f);
                } else if (fn == "Input.GetKey" && input && !args.empty()) {
                    return CSharpValue::FromBool(input->IsKeyDown(KeyNameToCode(args[0].Str)));
                } else if (fn == "Mathf.Sin") {
                    return CSharpValue::FromNumber(std::sin(argNum(0)));
                } else if (fn == "Mathf.Cos") {
                    return CSharpValue::FromNumber(std::cos(argNum(0)));
                } else if (fn == "Mathf.Abs") {
                    return CSharpValue::FromNumber(std::abs(argNum(0)));
                } else if (fn == "Physics.Raycast" && m_RaycastFn) {
                    const glm::vec3 origin = !args.empty() && args[0].Type == CSharpValue::Kind::Vec3 ? args[0].Vec : entity->Transform.Position;
                    const glm::vec3 dir = args.size() > 1 && args[1].Type == CSharpValue::Kind::Vec3 ? args[1].Vec : glm::vec3(0.0f, -1.0f, 0.0f);
                    const float maxD = args.size() > 2 ? argNum(2, 25.0f) : 25.0f;
                    float outDist = 0.0f;
                    UUID outHit{0};
                    return CSharpValue::FromBool(m_RaycastFn(origin, dir, maxD, entityId, outDist, outHit));
                } else if (fn == "EventBus.Emit" && !args.empty()) {
                    EmitEvent(args[0].Str, args.size() > 1 ? args[1] : CSharpValue::FromBool(true));
                } else if (fn == "Debug.Log" && m_LogHandler && !args.empty()) {
                    m_LogHandler("INFO", "C#:" + className, args[0].Type == CSharpValue::Kind::String ? args[0].Str : std::to_string(args[0].Num));
                }
                return {};
            }
            default:
                return {};
        }
    };

    execStmt = [&](const std::shared_ptr<AstNode>& stmt) {
        if (!stmt || returned) return;
        switch (stmt->NodeKind) {
            case AstNode::Kind::Block:
                for (const auto& ch : stmt->Children) {
                    execStmt(ch);
                    if (returned) break;
                }
                break;
            case AstNode::Kind::VarDecl:
                locals[stmt->Name] = stmt->Left ? evalExpr(stmt->Left) : CSharpValue{};
                break;
            case AstNode::Kind::ExprStmt:
                evalExpr(stmt->Left);
                break;
            case AstNode::Kind::If: {
                const auto cond = evalExpr(stmt->Cond);
                if (cond.Flag || cond.Num != 0.0) execStmt(stmt->Left);
                else if (stmt->Right) execStmt(stmt->Right);
                break;
            }
            case AstNode::Kind::While: {
                int guard = 0;
                while (!returned && guard++ < 512) {
                    const auto cond = evalExpr(stmt->Cond);
                    if (!cond.Flag && cond.Num == 0.0) break;
                    execStmt(stmt->Left);
                }
                break;
            }
            case AstNode::Kind::For: {
                if (stmt->Right) execStmt(stmt->Right);
                int guard = 0;
                while (!returned && guard++ < 512) {
                    if (stmt->Cond) {
                        const auto cond = evalExpr(stmt->Cond);
                        if (!cond.Flag && cond.Num == 0.0) break;
                    }
                    execStmt(stmt->Left);
                    if (stmt->Step) evalExpr(stmt->Step);
                }
                break;
            }
            case AstNode::Kind::Return:
                returned = true;
                break;
            default:
                break;
        }
    };

    if (const auto bpIt = m_Breakpoints.find(className); bpIt != m_Breakpoints.end() && !bpIt->second.empty()) {
        m_LastHitBreakpointLine = bpIt->second.front();
    }
    execStmt(methIt->second);
}

void CSharpRuntime::StepFixedUpdate(Scene& scene,
                                    const Input& input,
                                    PhysicsWorld& physics,
                                    Logger& logger,
                                    float fixedDeltaTime,
                                    double elapsedTime) {
    (void)physics;
    (void)logger;
    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Active || !entity.Script || !entity.Script->Enabled) continue;
        if (m_HasManagedCallbacks && m_ManagedCallbacks.OnInvokeBehaviourMethod) {
            m_ManagedCallbacks.OnInvokeBehaviourMethod(id, entity.Script->ClassName.c_str(), "OnFixedUpdate", fixedDeltaTime);
        }
        InvokeLifecycle(scene, id, entity.Script->ClassName, "OnFixedUpdate", &input, fixedDeltaTime, elapsedTime);
    }
}

void CSharpRuntime::StepUpdate(Scene& scene,
                               const Input& input,
                               PhysicsWorld& physics,
                               Logger& logger,
                               float deltaTime,
                               double elapsedTime) {
    (void)physics;
    if (!m_LogHandler) {
        SetLogHandler([&logger](const std::string& level, const std::string& category, const std::string& msg) {
            if (level == "ERROR") logger.Error(category, msg);
            else if (level == "WARN") logger.Warn(category, msg);
            else logger.Info(category, msg);
        });
    }
    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Active || !entity.Script || !entity.Script->Enabled) continue;
        if (m_HasManagedCallbacks && m_ManagedCallbacks.OnInvokeBehaviourMethod) {
            m_ManagedCallbacks.OnInvokeBehaviourMethod(id, entity.Script->ClassName.c_str(), "OnUpdate", deltaTime);
        }
        InvokeLifecycle(scene, id, entity.Script->ClassName, "OnUpdate", &input, deltaTime, elapsedTime);
        InvokeLifecycle(scene, id, entity.Script->ClassName, "OnLateUpdate", &input, deltaTime, elapsedTime);
    }
}

void CSharpRuntime::StepLateUpdate(Scene& scene,
                                   const Input& input,
                                   PhysicsWorld& physics,
                                   Logger& logger,
                                   float deltaTime,
                                   double elapsedTime) {
    (void)physics;
    (void)logger;
    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Active || !entity.Script || !entity.Script->Enabled) continue;
        if (m_HasManagedCallbacks && m_ManagedCallbacks.OnStepLateUpdate) {
            m_ManagedCallbacks.OnStepLateUpdate(id, entity.Script->ClassName.c_str(), deltaTime);
        }
        InvokeLifecycle(scene, id, entity.Script->ClassName, "OnLateUpdate", &input, deltaTime, elapsedTime);
    }
}

void CSharpRuntime::NotifyDestroy(Scene& scene, Logger& logger) {
    (void)logger;
    Input emptyInput;
    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Script || !entity.Script->Enabled) continue;
        if (m_HasManagedCallbacks && m_ManagedCallbacks.OnInvokeBehaviourMethod) {
            m_ManagedCallbacks.OnInvokeBehaviourMethod(id, entity.Script->ClassName.c_str(), "OnDestroy", 0.0f);
        }
        InvokeLifecycle(scene, id, entity.Script->ClassName, "OnDestroy", &emptyInput, 0.0f, 0.0);
    }
}

} // namespace Orvex
